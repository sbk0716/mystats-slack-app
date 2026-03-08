// ──────────────────────────────────────────────
// Slack API が返すエラーコードのうち、アプリで扱うもの
// チャンネルのメッセージ履歴取得時に発生しうるエラーを列挙
// ──────────────────────────────────────────────
export const SlackErrorCode = {
  CHANNEL_NOT_FOUND: "channel_not_found", // チャンネルが存在しない（削除済みなど）
  NOT_IN_CHANNEL: "not_in_channel", // Bot がチャンネルに参加していない
  IS_ARCHIVED: "is_archived", // チャンネルがアーカイブされている
  RATELIMITED: "ratelimited", // API レートリミットに達した
} as const;

// SlackErrorCode の値のユニオン型
export type SlackErrorCode =
  (typeof SlackErrorCode)[keyof typeof SlackErrorCode];
