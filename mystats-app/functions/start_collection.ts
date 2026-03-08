// ──────────────────────────────────────────────
// 収集ジョブ初期化関数
// ユーザーがデータ収集を開始した際に呼ばれ、ジョブレコードを Datastore に作成する
// collect_workflow の Step 2 で呼び出される
// ──────────────────────────────────────────────
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";
import WatchedChannelsDatastore from "../datastores/watched_channels.ts";
import CollectionJobsDatastore from "../datastores/collection_jobs.ts";
import { resolvePeriod } from "../utils/period_resolver.ts";
import {
  formatNoChannelsError,
  formatProgressStart,
} from "../utils/message_formatter.ts";
import { JobStatus } from "../types/index.ts";

// ──────────────────────────────────────────────
// 関数定義（入出力スキーマ）
// ──────────────────────────────────────────────
export const StartCollectionFunction = DefineFunction({
  callback_id: "start_collection_function",
  title: "収集ジョブ初期化",
  source_file: "functions/start_collection.ts",
  input_parameters: {
    properties: {
      user_id: { type: Schema.slack.types.user_id }, // 収集を依頼するユーザー
      period: { type: Schema.types.string }, // 期間タイプ: "today" | "this_week" | "custom"
      date_from: { type: Schema.types.string }, // カスタム期間の開始日（任意）
      date_to: { type: Schema.types.string }, // カスタム期間の終了日（任意）
    },
    required: ["user_id", "period"],
  },
  output_parameters: {
    properties: {
      success: { type: Schema.types.boolean }, // ジョブ作成が成功したかどうか
      message: { type: Schema.types.string }, // 結果メッセージ
    },
    required: ["success"],
  },
});

// ──────────────────────────────────────────────
// 関数の実行ハンドラー
// 処理の流れ:
//   1. ユーザーの登録チャンネルを取得
//   2. 期間をISO日付に変換
//   3. ジョブレコードを Datastore に作成
//   4. 進捗メッセージをユーザー DM に送信
//   5. 進捗メッセージの ts を保存（後で chat.update するため）
// ──────────────────────────────────────────────
export default SlackFunction(
  StartCollectionFunction,
  async ({ inputs, client }) => {
    const { user_id, period, date_from, date_to } = inputs;

    // ── 1. ユーザーの登録チャンネルを Datastore から取得 ──
    const channelsResp = await client.apps.datastore.query<
      typeof WatchedChannelsDatastore.definition // 型安全にするためジェネリクスで Datastore の型を指定
    >({
      datastore: WatchedChannelsDatastore.name,
      expression: "#uid = :uid", // DynamoDB フィルタ式
      expression_attributes: { "#uid": "user_id" }, // 予約語回避のための属性マッピング
      expression_values: { ":uid": user_id }, // バインドする値
    });

    if (!channelsResp.ok) {
      return {
        outputs: {
          success: false,
          message:
            `データストアの読み取りに失敗しました: ${channelsResp.error}`,
        },
      };
    }

    // チャンネルが1つも登録されていない場合はエラー
    if (channelsResp.items.length === 0) {
      return {
        outputs: {
          success: false,
          message: formatNoChannelsError(),
        },
      };
    }

    // ── 2. 期間タイプを ISO 日付範囲に変換 ──
    let resolved;
    try {
      resolved = resolvePeriod(
        period as "today" | "this_week" | "custom", // フォームの enum で制限されているため安全にキャスト
        date_from,
        date_to,
      );
    } catch (e) {
      return {
        outputs: {
          success: false,
          message: `期間の指定が不正です: ${(e as Error).message}`,
        },
      };
    }

    // ── 3. チャンネル情報を整理 ──
    const channelIds = channelsResp.items.map((ch) => ch.channel_id); // ID の配列
    const channelNames: Record<string, string> = {}; // ID → 名前のマップ
    for (const ch of channelsResp.items) {
      channelNames[ch.channel_id] = ch.channel_name;
    }

    // ── 4. ジョブレコードを Datastore に作成 ──
    const jobId = `${user_id}_${Date.now()}`; // ユーザーID + タイムスタンプで一意な ID を生成
    const now = new Date().toISOString();

    const putResp = await client.apps.datastore.put<
      typeof CollectionJobsDatastore.definition
    >({
      datastore: CollectionJobsDatastore.name,
      item: {
        job_id: jobId,
        user_id,
        status: JobStatus.PENDING, // 初期状態は「待機中」
        period_from: resolved.from, // 収集期間の開始日
        period_to: resolved.to, // 収集期間の終了日
        channel_ids: JSON.stringify(channelIds), // チャンネル ID を JSON 配列文字列で保存
        current_channel_index: 0, // 最初のチャンネルから処理開始
        current_cursor: "", // ページネーションカーソル（初期値は空）
        partial_stats: JSON.stringify({ // 最初のチャンネルの初期統計情報
          channel_id: channelIds[0],
          channel_name: channelNames[channelIds[0]],
          messages_sent: 0,
          mentions_received: 0,
          reactions_given: 0,
          reactions_received: 0,
          thread_participations: 0,
          files_shared: 0,
          message_details: [],
        }),
        completed_stats: "[]", // 完了済みチャンネルの統計（初期値は空配列）
        progress_ts: "", // 進捗メッセージの ts（後で設定）
        created_at: now,
        updated_at: now,
        error_message: "",
      },
    });

    if (!putResp.ok) {
      return {
        outputs: {
          success: false,
          message: `ジョブの作成に失敗しました: ${putResp.error}`,
        },
      };
    }

    // ── 5. 進捗メッセージをユーザー DM に送信 ──
    const channelNamesList = channelsResp.items.map((ch) => ch.channel_name);

    const msgResp = await client.chat.postMessage({
      channel: user_id, // ユーザー ID を指定すると DM になる
      text: formatProgressStart({
        periodFrom: resolved.from,
        periodTo: resolved.to,
        channelNames: channelNamesList,
        estimatedTime: estimateTime(channelIds.length, period), // 推定所要時間
      }),
    });

    // ── 6. 進捗メッセージの ts を Datastore に保存 ──
    // ts（タイムスタンプ）を保持することで、後から chat.update で進捗を更新できる
    if (msgResp.ok && msgResp.ts) {
      await client.apps.datastore.put<
        typeof CollectionJobsDatastore.definition
      >({
        datastore: CollectionJobsDatastore.name,
        item: {
          job_id: jobId,
          user_id,
          status: JobStatus.PENDING,
          period_from: resolved.from,
          period_to: resolved.to,
          channel_ids: JSON.stringify(channelIds),
          current_channel_index: 0,
          current_cursor: "",
          partial_stats: JSON.stringify({
            channel_id: channelIds[0],
            channel_name: channelNames[channelIds[0]],
            messages_sent: 0,
            mentions_received: 0,
            reactions_given: 0,
            reactions_received: 0,
            thread_participations: 0,
            files_shared: 0,
            message_details: [],
          }),
          completed_stats: "[]",
          progress_ts: msgResp.ts, // 送信したメッセージの ts をここで設定
          created_at: now,
          updated_at: now,
          error_message: "",
        },
      });
    }

    return {
      outputs: {
        success: true,
        message:
          `収集ジョブを開始しました。\n対象: ${channelIds.length}チャンネル (${resolved.from} 〜 ${resolved.to})\nバックグラウンドで処理します。完了時にDMでお知らせします。`,
      },
    };
  },
);

// ──────────────────────────────────────────────
// 推定所要時間を計算するヘルパー関数
// チャンネル数と期間に応じて大まかな推定を返す
// ──────────────────────────────────────────────
function estimateTime(channelCount: number, period: string): string {
  // 期間タイプごとの想定日数
  const daysMap: Record<string, number> = {
    today: 1,
    this_week: 7,
    custom: 14, // カスタムは最大2週間を想定
  };
  const days = daysMap[period] ?? 7;
  // 1チャンネルあたり days 回の API コールを想定（1時間に1回処理）
  const estimatedHours = channelCount * days;

  // 人間が読みやすい形式で返す
  if (estimatedHours <= 1) return "約1時間";
  if (estimatedHours <= 3) return "約3時間";
  if (estimatedHours <= 6) return "約6時間";
  return "6時間以上";
}
