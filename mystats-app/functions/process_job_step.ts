// ──────────────────────────────────────────────
// ジョブステップ処理関数
// Scheduled Trigger で定期的に呼び出され、データ収集ジョブを1ステップずつ処理する
// 1回の呼び出しで全チャンネルのメッセージ履歴を収集し、完了時にレポートを出力する
// job_processor_workflow の Step 1 で呼び出される
// ──────────────────────────────────────────────
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";
import CollectionJobsDatastore from "../datastores/collection_jobs.ts";
import { periodToTimestamps } from "../utils/period_resolver.ts";
import {
  type ChannelStats,
  emptyChannelStats,
  extractStatsFromMessages,
} from "../utils/stats_aggregator.ts";
import { buildFileName, buildJsonReport } from "../utils/json_builder.ts";
import { uploadFileToSlack } from "../utils/file_uploader.ts";
import {
  formatApiError,
  formatCompletionSummary,
  formatProgressUpdate,
  formatTimeoutError,
} from "../utils/message_formatter.ts";
import { type CollectionJob, JobStatus } from "../types/index.ts";
import { SlackErrorCode } from "../types/errors.ts";

// ── 定数 ──
const HISTORY_LIMIT = 15; // 1回の conversations.history API コールで取得するメッセージ数
const JOB_TIMEOUT_HOURS = 24; // ジョブのタイムアウト時間（作成から24時間で強制失敗）
const API_WAIT_MS = 1_000; // API コール間の待機時間（ミリ秒）。レートリミット対策
const RATE_LIMIT_MAX_RETRIES = 3; // レートリミット発生時の最大リトライ回数

// Promise ベースの sleep ヘルパー
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ──────────────────────────────────────────────
// 関数定義（入出力スキーマ）
// 入力パラメータなし（処理対象は Datastore から自動取得する）
// ──────────────────────────────────────────────
export const ProcessJobStepFunction = DefineFunction({
  callback_id: "process_job_step_function",
  title: "ジョブステップ処理",
  source_file: "functions/process_job_step.ts",
  input_parameters: {
    properties: {},
    required: [],
  },
  output_parameters: {
    properties: {
      processed: { type: Schema.types.boolean }, // ジョブを処理したかどうか
    },
    required: ["processed"],
  },
});

// ──────────────────────────────────────────────
// 関数の実行ハンドラー
// 処理の流れ:
//   1. PENDING または COLLECTING のジョブを Datastore から検索
//   2. タイムアウトチェック（24時間超過で失敗）
//   3. ステータスを COLLECTING に更新
//   4. 全チャンネルのメッセージ履歴をループで収集
//   5. 全チャンネル完了時にレポート出力 & ユーザー通知
// ──────────────────────────────────────────────
export default SlackFunction(
  ProcessJobStepFunction,
  async ({ client }) => {
    // ── 1. PENDING または COLLECTING のジョブを検索 ──
    const jobsResp = await client.apps.datastore.query<
      typeof CollectionJobsDatastore.definition
    >({
      datastore: CollectionJobsDatastore.name,
      expression: "#s = :pending OR #s = :collecting", // DynamoDB のフィルタ式
      expression_attributes: { "#s": "status" }, // "status" は予約語の可能性があるためマッピング
      expression_values: {
        ":pending": JobStatus.PENDING, // 待機中のジョブ
        ":collecting": JobStatus.COLLECTING, // 収集中のジョブ
      },
    });

    // 処理対象のジョブがない場合は何もしない
    if (!jobsResp.ok || jobsResp.items.length === 0) {
      return { outputs: { processed: false } };
    }

    // 最初に見つかったジョブを処理対象とする
    const job = jobsResp.items[0] as unknown as CollectionJob;
    const now = new Date();

    // ── 2. タイムアウトチェック（24時間超過で強制失敗） ──
    const createdAt = new Date(job.created_at);
    const hoursDiff = (now.getTime() - createdAt.getTime()) / (1000 * 60 * 60);
    if (hoursDiff > JOB_TIMEOUT_HOURS) {
      // ジョブを FAILED に更新し、ユーザーにタイムアウトを通知
      await updateJob(client, job, {
        status: JobStatus.FAILED,
        error_message: "タイムアウト（24時間超過）",
        updated_at: now.toISOString(),
      });
      await notifyUser(
        client,
        job.user_id,
        job.progress_ts,
        formatTimeoutError(),
      );
      return { outputs: { processed: true } };
    }

    // ── 3. PENDING → COLLECTING にステータスを更新 ──
    if (job.status === JobStatus.PENDING) {
      await updateJob(client, job, {
        status: JobStatus.COLLECTING,
        updated_at: now.toISOString(),
      });
      job.status = JobStatus.COLLECTING; // ローカル変数も更新
    }

    // チャンネル ID 配列と完了済み統計を JSON からパース
    const channelIds: string[] = JSON.parse(job.channel_ids);
    const completedStats: ChannelStats[] = JSON.parse(job.completed_stats);
    const startIndex = job.current_channel_index;

    // 全チャンネルが既に処理済みの場合（安全チェック）
    if (startIndex >= channelIds.length) {
      await finishAllChannels(client, job, completedStats);
      return { outputs: { processed: true } };
    }

    // 期間を Unix タイムスタンプに変換（Slack API の oldest/latest パラメータ用）
    const { oldest, latest } = periodToTimestamps({
      from: job.period_from,
      to: job.period_to,
    });

    // ── 4. チャンネルごとにメッセージ履歴を収集 ──
    for (let i = startIndex; i < channelIds.length; i++) {
      const channelId = channelIds[i];
      // チャンネル名を Slack API から取得（表示用）
      const channelName = await resolveChannelName(client, channelId);
      // 空の統計オブジェクトを作成（メッセージを処理しながら値を蓄積する）
      const stats = emptyChannelStats(channelId, channelName);
      // ページネーションカーソル（最初のチャンネルだけ前回の続きから）
      let cursor = i === startIndex ? job.current_cursor : "";

      // ── このチャンネルの全ページを処理するループ ──
      let channelDone = false;
      while (!channelDone) {
        // conversations.history API のパラメータを構築
        const historyParams: Record<string, string | number | boolean> = {
          channel: channelId, // 対象チャンネル
          oldest, // 期間の開始（Unix タイムスタンプ）
          latest, // 期間の終了（Unix タイムスタンプ）
          limit: HISTORY_LIMIT, // 1回あたりの取得メッセージ数
          inclusive: true, // oldest/latest の境界を含める
        };
        if (cursor) {
          historyParams.cursor = cursor; // 前回の続きから取得
        }

        // レートリミット対応付きで API を呼び出す
        const historyResp = await callHistoryWithRetry(
          client,
          historyParams,
        );

        if (!historyResp.ok) {
          const error = historyResp.error as string;
          // スキップ可能なエラー: チャンネルが見つからない、未参加、アーカイブ済み
          if (
            error === SlackErrorCode.CHANNEL_NOT_FOUND ||
            error === SlackErrorCode.NOT_IN_CHANNEL ||
            error === SlackErrorCode.IS_ARCHIVED
          ) {
            break; // このチャンネルをスキップして次へ
          }

          // 致命的なエラー: ジョブを FAILED にしてユーザーに通知
          await updateJob(client, job, {
            status: JobStatus.FAILED,
            error_message: `API error: ${error}`,
            updated_at: new Date().toISOString(),
          });
          await notifyUser(
            client,
            job.user_id,
            job.progress_ts,
            formatApiError(error),
          );
          return { outputs: { processed: true } };
        }

        // 取得したメッセージから統計情報を抽出・蓄積
        const messages = historyResp.messages ?? [];
        extractStatsFromMessages(messages, job.user_id, stats);

        // 次のページがあればカーソルを更新、なければこのチャンネルは完了
        const nextCursor = historyResp.response_metadata?.next_cursor ?? "";
        if (nextCursor) {
          cursor = nextCursor;
          await sleep(API_WAIT_MS); // レートリミット対策で待機
        } else {
          channelDone = true; // このチャンネルの全メッセージを処理完了
        }
      }

      // このチャンネルの統計を完了リストに追加
      completedStats.push(stats);

      // ── 全チャンネル完了チェック ──
      const nextIndex = i + 1;
      if (nextIndex >= channelIds.length) {
        // 全チャンネル処理完了 → レポート出力 & 通知
        await finishAllChannels(client, job, completedStats);
        return { outputs: { processed: true } };
      }

      // ── Datastore に途中経過を保存 & 進捗を更新 ──
      await updateJob(client, job, {
        current_channel_index: nextIndex,
        current_cursor: "", // 次のチャンネルは先頭から
        partial_stats: JSON.stringify(
          emptyChannelStats(channelIds[nextIndex], channelIds[nextIndex]),
        ),
        completed_stats: JSON.stringify(completedStats),
        updated_at: new Date().toISOString(),
      });
      await updateProgress(client, job, nextIndex, channelIds.length);
    }

    return { outputs: { processed: true } };
  },
);

// ──────────────────────────────────────────────
// conversations.history をレートリミット対応で呼び出す
// レートリミット（429）の場合は指数バックオフでリトライする
// ──────────────────────────────────────────────
async function callHistoryWithRetry(
  // deno-lint-ignore no-explicit-any
  client: any,
  params: Record<string, string | number | boolean>,
  maxRetries = RATE_LIMIT_MAX_RETRIES,
  // deno-lint-ignore no-explicit-any
): Promise<any> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const resp = await client.conversations.history(params);
    // 成功 or レートリミット以外のエラーならそのまま返す
    if (resp.ok || resp.error !== SlackErrorCode.RATELIMITED) {
      return resp;
    }
    // レートリミット → 指数バックオフで待機（1秒, 2秒, 4秒, ...）
    const waitMs = API_WAIT_MS * Math.pow(2, attempt);
    await sleep(waitMs);
  }
  // 全リトライ失敗 → レートリミットエラーを返す
  return { ok: false, error: SlackErrorCode.RATELIMITED };
}

// ──────────────────────────────────────────────
// ジョブレコードを Datastore に更新する
// 既存のジョブ情報に updates をマージして put する
// ──────────────────────────────────────────────
async function updateJob(
  // deno-lint-ignore no-explicit-any
  client: any,
  job: CollectionJob,
  updates: Partial<CollectionJob>,
) {
  const putResp = await client.apps.datastore.put({
    datastore: CollectionJobsDatastore.name,
    item: {
      // 既存のジョブ情報を全て含めた上で、変更したいフィールドだけ上書き
      job_id: job.job_id,
      user_id: job.user_id,
      status: job.status,
      period_from: job.period_from,
      period_to: job.period_to,
      channel_ids: job.channel_ids,
      current_channel_index: job.current_channel_index,
      current_cursor: job.current_cursor,
      partial_stats: job.partial_stats,
      completed_stats: job.completed_stats,
      progress_ts: job.progress_ts,
      created_at: job.created_at,
      updated_at: job.updated_at,
      error_message: job.error_message ?? "",
      ...updates, // 変更するフィールドで上書き
    },
  });
  if (!putResp.ok) {
    console.error(`ジョブ更新に失敗 (job_id=${job.job_id}):`, putResp.error);
  }
}

// ──────────────────────────────────────────────
// ユーザーに DM でメッセージを送信する
// ──────────────────────────────────────────────
async function notifyUser(
  // deno-lint-ignore no-explicit-any
  client: any,
  userId: string,
  _progressTs: string, // 将来的に chat.update で使う可能性があるが、現在は未使用
  text: string,
) {
  await client.chat.postMessage({
    channel: userId, // ユーザー ID を指定すると DM になる
    text,
  });
}

// ──────────────────────────────────────────────
// 進捗メッセージを更新する
// 各チャンネルの処理状況をフォーマットしてユーザーに通知する
// ──────────────────────────────────────────────
async function updateProgress(
  // deno-lint-ignore no-explicit-any
  client: any,
  job: CollectionJob,
  currentIndex: number,
  _totalChannels: number,
) {
  const completedStats: ChannelStats[] = JSON.parse(
    job.completed_stats ?? "[]",
  );
  const channelIds: string[] = JSON.parse(job.channel_ids);

  // チャンネル名の配列を構築（完了済み → 処理中 → 未処理の順）
  const channelNames = channelIds.map((id, i) => {
    if (i < completedStats.length) {
      return completedStats[i].channel_name; // 完了済みチャンネルは統計から名前を取得
    }
    if (i === currentIndex) {
      // 現在処理中のチャンネルは partial_stats から名前を取得
      const partial: ChannelStats = JSON.parse(job.partial_stats ?? "{}");
      return partial.channel_name || id;
    }
    return id; // 未処理チャンネルは ID をフォールバック
  });

  // 完了済みチャンネルのメッセージ数（進捗表示用）
  const completedMessageCounts = completedStats.map((s) => s.messages_sent);

  const text = formatProgressUpdate({
    periodFrom: job.period_from,
    periodTo: job.period_to,
    channelNames,
    currentIndex,
    completedMessageCounts,
  });

  await notifyUser(client, job.user_id, job.progress_ts, text);
}

// ──────────────────────────────────────────────
// チャンネル名を Slack API から取得する
// 取得に失敗した場合はチャンネル ID をフォールバックとして返す
// ──────────────────────────────────────────────
async function resolveChannelName(
  // deno-lint-ignore no-explicit-any
  client: any,
  channelId: string,
): Promise<string> {
  try {
    const resp = await client.conversations.info({ channel: channelId });
    if (resp.ok) {
      return resp.channel?.name ?? channelId;
    }
  } catch {
    // API エラーの場合は ID をそのまま返す（致命的ではない）
  }
  return channelId;
}

// ──────────────────────────────────────────────
// 全チャンネルの処理が完了した際の仕上げ処理
// ジョブを COMPLETED に更新 → JSON レポート生成 → ファイルアップロード → 完了通知
// ──────────────────────────────────────────────
async function finishAllChannels(
  // deno-lint-ignore no-explicit-any
  client: any,
  job: CollectionJob,
  completedStats: ChannelStats[],
) {
  const now = new Date().toISOString();
  // ジョブステータスを COMPLETED に更新
  await updateJob(client, job, {
    status: JobStatus.COMPLETED,
    completed_stats: JSON.stringify(completedStats),
    current_channel_index: JSON.parse(job.channel_ids).length, // 全チャンネル処理済みを示す
    updated_at: now,
  });

  // ── ユーザー情報を取得（レポートのメタデータ用） ──
  let userName = job.user_id; // フォールバック値
  try {
    const userInfo = await client.users.info({ user: job.user_id });
    if (userInfo.ok) {
      userName = userInfo.user?.real_name ?? userInfo.user?.name ?? job.user_id;
    }
  } catch (e) {
    console.error("ユーザー情報の取得に失敗:", e);
  }

  // ── ワークスペース情報を取得（レポートのメタデータ用） ──
  let workspaceId = "";
  try {
    const authResp = await client.auth.test();
    if (authResp.ok) {
      workspaceId = authResp.team_id ?? "";
    }
  } catch (e) {
    console.error("ワークスペース情報の取得に失敗:", e);
  }

  // ── JSON レポートを生成 ──
  const jsonContent = buildJsonReport(completedStats, {
    user_id: job.user_id,
    user_name: userName,
    workspace_id: workspaceId,
    period_from: job.period_from,
    period_to: job.period_to,
  });

  // ファイル名を生成（例: mystats_U12345_2024-01-01_2024-01-07.json）
  const filename = buildFileName(job.user_id, job.period_from, job.period_to);

  // ── ファイルをアップロード ──
  let exportSuccess = true;
  try {
    await uploadFileToSlack(client, job.user_id, filename, jsonContent);
  } catch {
    exportSuccess = false; // アップロード失敗してもサマリーは送信する
  }

  // ── 完了サマリーをユーザーに DM で送信 ──
  const summaryText = formatCompletionSummary({
    periodFrom: job.period_from,
    periodTo: job.period_to,
    stats: completedStats,
    filename,
    exportSuccess,
  });

  await notifyUser(client, job.user_id, job.progress_ts, summaryText);
}
