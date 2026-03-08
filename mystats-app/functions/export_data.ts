// ──────────────────────────────────────────────
// データエクスポート関数
// 完了済みジョブの統計データを JSON レポートとしてエクスポートする
// process_job_step.ts の finishAllChannels と類似の処理だが、
// ジョブ ID を指定して単独でエクスポートを再実行できる
// ──────────────────────────────────────────────
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";
import CollectionJobsDatastore from "../datastores/collection_jobs.ts";
import type { ChannelStats } from "../utils/stats_aggregator.ts";
import { buildFileName, buildJsonReport } from "../utils/json_builder.ts";
import { uploadFileToSlack } from "../utils/file_uploader.ts";
import { formatCompletionSummary } from "../utils/message_formatter.ts";
import { JobStatus } from "../types/index.ts";

// ──────────────────────────────────────────────
// 関数定義（入出力スキーマ）
// ──────────────────────────────────────────────
export const ExportDataFunction = DefineFunction({
  callback_id: "export_data_function",
  title: "データエクスポート",
  source_file: "functions/export_data.ts",
  input_parameters: {
    properties: {
      job_id: { type: Schema.types.string }, // エクスポート対象のジョブ ID
    },
    required: ["job_id"],
  },
  output_parameters: {
    properties: {
      success: { type: Schema.types.boolean }, // エクスポートが成功したかどうか
      summary: { type: Schema.types.string }, // サマリーメッセージ
    },
    required: ["success"],
  },
});

// ──────────────────────────────────────────────
// 関数の実行ハンドラー
// 処理の流れ:
//   1. ジョブレコードを Datastore から取得
//   2. ユーザー情報を取得（レポートのメタデータ用）
//   3. ワークスペース情報を取得
//   4. JSON レポートを生成
//   5. ファイルをユーザー DM にアップロード
//   6. ジョブステータスを COMPLETED に更新
// ──────────────────────────────────────────────
export default SlackFunction(
  ExportDataFunction,
  async ({ inputs, client }) => {
    const { job_id } = inputs;

    // ── 1. ジョブレコードを Datastore から取得 ──
    const jobResp = await client.apps.datastore.get<
      typeof CollectionJobsDatastore.definition
    >({
      datastore: CollectionJobsDatastore.name,
      id: job_id,
    });

    if (!jobResp.ok || !jobResp.item) {
      return {
        outputs: {
          success: false,
          summary: `ジョブの取得に失敗しました: ${
            jobResp.error ?? "not found"
          }`,
        },
      };
    }

    const job = jobResp.item;
    // completed_stats を JSON からパース（チャンネルごとの統計情報の配列）
    const completedStats: ChannelStats[] = JSON.parse(
      job.completed_stats ?? "[]",
    );

    // エクスポートするデータがない場合はエラー
    if (completedStats.length === 0) {
      return {
        outputs: {
          success: false,
          summary: "エクスポートするデータがありません。",
        },
      };
    }

    // ── 2. ユーザー情報を取得（レポートの user_name に使用） ──
    let userName = job.user_id; // フォールバック値
    try {
      const userInfo = await client.users.info({ user: job.user_id });
      if (userInfo.ok) {
        userName = userInfo.user?.real_name ??
          userInfo.user?.name ?? job.user_id;
      }
    } catch (e) {
      // ユーザー情報取得は必須ではないため、失敗しても続行
      console.error("ユーザー情報の取得に失敗:", e);
    }

    // ── 3. ワークスペース情報を取得（レポートの workspace_id に使用） ──
    let workspaceId = "";
    try {
      const authResp = await client.auth.test();
      if (authResp.ok) {
        workspaceId = authResp.team_id ?? "";
      }
    } catch (e) {
      // workspace_id は空文字のままフォールバック
      console.error("ワークスペース情報の取得に失敗:", e);
    }

    // ── 4. JSON レポートを生成 ──
    const jsonContent = buildJsonReport(completedStats, {
      user_id: job.user_id,
      user_name: userName,
      workspace_id: workspaceId,
      period_from: job.period_from,
      period_to: job.period_to,
    });

    // ファイル名を生成（例: mystats_U12345_2024-01-01_2024-01-07.json）
    const filename = buildFileName(
      job.user_id,
      job.period_from,
      job.period_to,
    );

    // ── 5. ファイルをユーザー DM にアップロード ──
    try {
      await uploadFileToSlack(client, job.user_id, filename, jsonContent);
    } catch (e) {
      return {
        outputs: {
          success: false,
          summary: `ファイルアップロードに失敗しました: ${
            (e as Error).message
          }`,
        },
      };
    }

    // ── 6. 完了サマリーを生成 ──
    const summaryText = formatCompletionSummary({
      periodFrom: job.period_from,
      periodTo: job.period_to,
      stats: completedStats,
      filename,
      exportSuccess: true,
    });

    // ── 7. ジョブステータスを COMPLETED に更新 ──
    await client.apps.datastore.put({
      datastore: CollectionJobsDatastore.name,
      item: {
        ...job, // 既存のジョブ情報をスプレッドで展開
        status: JobStatus.COMPLETED,
        updated_at: new Date().toISOString(),
      },
    });

    return {
      outputs: {
        success: true,
        summary: summaryText,
      },
    };
  },
);
