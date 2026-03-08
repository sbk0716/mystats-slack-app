// ──────────────────────────────────────────────
// ジョブのステータスを表す定数オブジェクト
// as const を使うことでリテラル型として扱え、型安全になる
// ──────────────────────────────────────────────
export const JobStatus = {
  PENDING: "pending", // 作成直後。まだ処理が始まっていない
  COLLECTING: "collecting", // メッセージ収集中（チャンネルを順番に処理している）
  COMPLETED: "completed", // 全チャンネルの収集が完了し、レポートを出力済み
  FAILED: "failed", // タイムアウトやエラーで失敗した
} as const;

// JobStatus の値のユニオン型（"pending" | "collecting" | "completed" | "failed"）
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

// ──────────────────────────────────────────────
// データ収集ジョブを表すインターフェース
// Datastore（collection_jobs）の1レコードに対応する
// ──────────────────────────────────────────────
export interface CollectionJob {
  job_id: string; // ジョブの一意識別子（UUID）
  user_id: string; // データ収集を依頼した Slack ユーザーの ID
  status: JobStatus; // 現在のジョブステータス
  channel_ids: string; // 収集対象チャンネル ID の JSON 配列文字列（例: '["C01","C02"]'）
  current_channel_index: number; // 現在処理中のチャンネルのインデックス（0始まり）
  current_cursor: string; // Slack API のページネーション用カーソル（空文字なら先頭から取得）
  partial_stats: string; // 処理中チャンネルの途中経過の統計情報（JSON 文字列）
  completed_stats: string; // 処理完了したチャンネルの統計情報の配列（JSON 文字列）
  period_from: string; // 収集期間の開始日（ISO 8601 形式、例: "2024-01-01"）
  period_to: string; // 収集期間の終了日（ISO 8601 形式）
  progress_ts: string; // 進捗メッセージの Slack タイムスタンプ（chat.update で更新するため保持）
  created_at: string; // ジョブ作成日時（ISO 8601）
  updated_at: string; // 最終更新日時（ISO 8601）
  error_message?: string; // 失敗時のエラーメッセージ（成功時は undefined）
}
