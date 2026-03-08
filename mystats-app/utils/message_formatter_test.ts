// ──────────────────────────────────────────────
// message_formatter のテスト
// 各種メッセージフォーマット関数の出力内容を検証する
// ──────────────────────────────────────────────
import { assertStringIncludes } from "@std/assert";
import {
  formatApiError,
  formatChannelAdded,
  formatChannelList,
  formatChannelRemoved,
  formatCompletionSummary,
  formatNoChannelsError,
  formatProgressStart,
  formatProgressUpdate,
  formatTimeoutError,
} from "./message_formatter.ts";

// ── 進捗メッセージのテスト ──

// 開始メッセージに期間・チャンネル名・件数・推定時間が含まれること
Deno.test("formatProgressStart - includes period and channels", () => {
  const result = formatProgressStart({
    periodFrom: "2026-03-01",
    periodTo: "2026-03-07",
    channelNames: ["general", "dev-team"],
    estimatedTime: "約1時間",
  });

  assertStringIncludes(result, "2026-03-01");
  assertStringIncludes(result, "2026-03-07");
  assertStringIncludes(result, "#general");
  assertStringIncludes(result, "#dev-team");
  assertStringIncludes(result, "2件");
  assertStringIncludes(result, "約1時間");
});

// 進捗更新メッセージで完了チャンネルと処理中チャンネルが正しく表示されること
Deno.test("formatProgressUpdate - shows current channel", () => {
  const result = formatProgressUpdate({
    periodFrom: "2026-03-01",
    periodTo: "2026-03-07",
    channelNames: ["general", "dev-team"],
    currentIndex: 1, // 2番目のチャンネルを処理中
    completedMessageCounts: [5], // 1番目のチャンネルは5件完了
  });

  assertStringIncludes(result, "#general");
  assertStringIncludes(result, "完了 (5件)");
  assertStringIncludes(result, "#dev-team");
  assertStringIncludes(result, "処理中");
});

// ── 完了サマリーのテスト ──

// 完了サマリーに統計値とファイル名が含まれること
Deno.test("formatCompletionSummary - includes stats and filename", () => {
  const result = formatCompletionSummary({
    periodFrom: "2026-03-01",
    periodTo: "2026-03-07",
    stats: [
      {
        channel_id: "C001",
        channel_name: "general",
        messages_sent: 10,
        mentions_received: 3,
        reactions_given: 2,
        reactions_received: 5,
        thread_participations: 1,
        files_shared: 0,
        message_details: [],
      },
    ],
    filename: "mystats_U001_20260301_20260307.json",
    exportSuccess: true,
  });

  assertStringIncludes(result, "データ収集が完了しました");
  assertStringIncludes(result, "10件");
  assertStringIncludes(result, "mystats_U001_20260301_20260307.json");
});

// エクスポート失敗時に警告メッセージが表示されること
Deno.test("formatCompletionSummary - export failure warning", () => {
  const result = formatCompletionSummary({
    periodFrom: "2026-03-01",
    periodTo: "2026-03-07",
    stats: [],
    filename: "test.json",
    exportSuccess: false,
  });

  assertStringIncludes(result, "ファイルアップロードに失敗");
});

// ── エラーメッセージのテスト ──

// タイムアウトエラーメッセージのテスト
Deno.test("formatTimeoutError - includes timeout message", () => {
  const result = formatTimeoutError();
  assertStringIncludes(result, "タイムアウト");
  assertStringIncludes(result, "24時間");
});

// API エラーメッセージにエラー内容が含まれること
Deno.test("formatApiError - includes error detail", () => {
  const result = formatApiError("rate_limited");
  assertStringIncludes(result, "rate_limited");
  assertStringIncludes(result, "エラーが発生");
});

// チャンネル未登録エラーに登録案内が含まれること
Deno.test("formatNoChannelsError - includes registration guidance", () => {
  const result = formatNoChannelsError();
  assertStringIncludes(result, "登録されていません");
  assertStringIncludes(result, "チャンネルの管理");
});

// ── チャンネル管理メッセージのテスト ──

// チャンネル追加メッセージにチャンネル名と件数が含まれること
Deno.test("formatChannelAdded - shows name and count", () => {
  const result = formatChannelAdded("general", 3);
  assertStringIncludes(result, "#general");
  assertStringIncludes(result, "3/10件");
  assertStringIncludes(result, "/invite"); // Bot 招待案内
});

// チャンネル削除メッセージに残数が含まれること
Deno.test("formatChannelRemoved - shows count", () => {
  const result = formatChannelRemoved(2);
  assertStringIncludes(result, "削除しました");
  assertStringIncludes(result, "2/10件");
});

// チャンネル一覧にチャンネル名と件数が含まれること
Deno.test("formatChannelList - shows channels", () => {
  const result = formatChannelList([
    { channel_name: "general", added_at: "2026-03-01" },
    { channel_name: "dev-team", added_at: "2026-03-02" },
  ]);

  assertStringIncludes(result, "#general");
  assertStringIncludes(result, "#dev-team");
  assertStringIncludes(result, "2/10件");
});

// 空の一覧で未登録メッセージが表示されること
Deno.test("formatChannelList - empty list", () => {
  const result = formatChannelList([]);
  assertStringIncludes(result, "登録されていません");
});
