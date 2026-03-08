// ──────────────────────────────────────────────
// テスト用フィクスチャ（モックデータ生成）
// テストで使う CollectionJob のモックレコードを生成する関数群
// ──────────────────────────────────────────────

/**
 * process_job_step テスト用のモックジョブレコードを生成する
 * デフォルトは「collecting 状態 / 1チャンネル / 統計なし」のジョブ
 * overrides で任意のフィールドを上書きできる
 */
export function makeJob(overrides: Record<string, unknown> = {}) {
  return {
    job_id: "U001_1709700000000", // テスト用の固定ジョブ ID
    user_id: "U001", // テスト用のユーザー ID
    status: "collecting", // デフォルトは収集中
    period_from: "2026-03-01", // テスト用の収集期間（開始）
    period_to: "2026-03-07", // テスト用の収集期間（終了）
    channel_ids: JSON.stringify(["C001"]), // 1チャンネルのみ
    current_channel_index: 0, // 最初のチャンネルから
    current_cursor: "", // ページネーションなし
    partial_stats: JSON.stringify({ // 空の統計情報
      channel_id: "C001",
      channel_name: "general",
      messages_sent: 0,
      mentions_received: 0,
      reactions_given: 0,
      reactions_received: 0,
      thread_participations: 0,
      files_shared: 0,
      message_details: [],
    }),
    completed_stats: "[]", // 完了済みチャンネルなし
    progress_ts: "1234567890.123456", // テスト用の進捗メッセージ ts
    created_at: new Date().toISOString(), // 現在時刻（タイムアウトテストで上書きされる）
    updated_at: new Date().toISOString(),
    error_message: "",
    ...overrides, // テストケースごとに必要なフィールドを上書き
  };
}

/**
 * export_data テスト用のモックジョブレコードを生成する
 * makeJob との違い: completed_stats に統計データが入っている（エクスポート対象あり）
 */
export function makeJobWithStats(overrides: Record<string, unknown> = {}) {
  return {
    job_id: "U001_1709700000000",
    user_id: "U001",
    status: "collecting",
    period_from: "2026-03-01",
    period_to: "2026-03-07",
    channel_ids: JSON.stringify(["C001"]),
    current_channel_index: 1, // 全チャンネル処理済み
    current_cursor: "",
    partial_stats: "{}", // 処理中の統計なし
    completed_stats: JSON.stringify([ // 完了済みチャンネルの統計が1件ある
      {
        channel_id: "C001",
        channel_name: "general",
        messages_sent: 5,
        mentions_received: 2,
        reactions_given: 3,
        reactions_received: 1,
        thread_participations: 1,
        files_shared: 0,
        message_details: [ // メッセージ詳細が1件
          {
            ts: "1709700000.000000",
            channel_id: "C001",
            channel_name: "general",
            text_preview: "Hello",
            is_thread_reply: false,
            has_file: false,
            datetime: "2026-03-06T10:00:00.000Z",
          },
        ],
      },
    ]),
    progress_ts: "1234567890.123456",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    error_message: "",
    ...overrides,
  };
}
