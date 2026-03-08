// ──────────────────────────────────────────────
// 収集ジョブ Datastore 定義
// ユーザーが開始したデータ収集ジョブの状態を管理する
// 非同期ジョブキューとして機能し、定期実行の ProcessJobStep が順次処理する
// ──────────────────────────────────────────────
import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

const CollectionJobsDatastore = DefineDatastore({
  name: "collection_jobs", // テーブル名（manifest.ts で参照される）
  primary_key: "job_id", // ジョブごとに一意な UUID
  attributes: {
    job_id: {
      type: Schema.types.string, // ジョブの一意識別子
    },
    user_id: {
      type: Schema.types.string, // データ収集を依頼したユーザーの Slack ID
    },
    status: {
      type: Schema.types.string, // ジョブの状態（pending / collecting / completed / failed）
    },
    period_from: {
      type: Schema.types.string, // 収集期間の開始日（ISO 8601）
    },
    period_to: {
      type: Schema.types.string, // 収集期間の終了日（ISO 8601）
    },
    channel_ids: {
      type: Schema.types.string, // 収集対象チャンネル ID の JSON 配列文字列
    },
    current_channel_index: {
      type: Schema.types.number, // 現在処理中のチャンネルインデックス（0始まり）
    },
    current_cursor: {
      type: Schema.types.string, // Slack API ページネーション用カーソル
    },
    partial_stats: {
      type: Schema.types.string, // 処理中チャンネルの途中経過統計（JSON 文字列）
    },
    completed_stats: {
      type: Schema.types.string, // 処理完了チャンネルの統計配列（JSON 文字列）
    },
    progress_ts: {
      type: Schema.types.string, // 進捗メッセージの ts（chat.update で更新するため保持）
    },
    created_at: {
      type: Schema.types.string, // ジョブ作成日時（ISO 8601）
    },
    updated_at: {
      type: Schema.types.string, // 最終更新日時（ISO 8601）
    },
    error_message: {
      type: Schema.types.string, // 失敗時のエラーメッセージ
    },
  },
});

export default CollectionJobsDatastore;
