// ──────────────────────────────────────────────
// json_builder のテスト
// JSON レポート生成とファイル名生成を検証する
// ──────────────────────────────────────────────
import { assertEquals } from "@std/assert";
import { buildFileName, buildJsonReport } from "./json_builder.ts";
import type { ChannelStats } from "./stats_aggregator.ts";

// テスト用のサンプル統計データ（2チャンネル分）
const sampleStats: ChannelStats[] = [
  {
    channel_id: "C001",
    channel_name: "general",
    messages_sent: 10,
    mentions_received: 3,
    reactions_given: 5,
    reactions_received: 8,
    thread_participations: 2,
    files_shared: 1,
    message_details: [
      {
        ts: "1709700000.000000",
        channel_id: "C001",
        channel_name: "general",
        text_preview: "Hello world",
        is_thread_reply: false,
        has_file: false,
        datetime: "2026-03-06T10:00:00.000Z",
      },
    ],
  },
  {
    channel_id: "C002",
    channel_name: "dev-team",
    messages_sent: 20,
    mentions_received: 5,
    reactions_given: 10,
    reactions_received: 4,
    thread_participations: 6,
    files_shared: 2,
    message_details: [
      {
        ts: "1709700001.000000",
        channel_id: "C002",
        channel_name: "dev-team",
        text_preview: "PR review done",
        is_thread_reply: true,
        has_file: true,
        datetime: "2026-03-06T09:00:00.000Z", // general より早い時刻
      },
    ],
  },
];

// テスト用のメタ情報
const meta = {
  user_id: "U001",
  user_name: "testuser",
  workspace_id: "T001",
  period_from: "2026-03-01",
  period_to: "2026-03-07",
};

// レポートの構造が正しいこと（meta, summary, channels, messages）
Deno.test("buildJsonReport - correct structure", () => {
  const json = buildJsonReport(sampleStats, meta);
  const report = JSON.parse(json);

  // meta セクションの検証
  assertEquals(report.meta.app_version, "1.0.0");
  assertEquals(report.meta.user_id, "U001");
  assertEquals(report.meta.period_from, "2026-03-01");
  assertEquals(report.meta.watched_channels_count, 2);

  // summary セクションの検証（2チャンネル合計）
  assertEquals(report.summary.total_messages_sent, 30); // 10 + 20
  assertEquals(report.summary.total_mentions_received, 8); // 3 + 5
  assertEquals(report.summary.total_reactions_given, 15); // 5 + 10
  assertEquals(report.summary.total_reactions_received, 12); // 8 + 4
  assertEquals(report.summary.total_thread_participations, 8); // 2 + 6
  assertEquals(report.summary.total_files_shared, 3); // 1 + 2
  assertEquals(report.summary.channels_active, 2);
});

// channels がメッセージ数の降順でソートされていること
Deno.test("buildJsonReport - channels sorted by messages_sent desc", () => {
  const json = buildJsonReport(sampleStats, meta);
  const report = JSON.parse(json);

  assertEquals(report.channels[0].channel_name, "dev-team"); // 20件（多い）
  assertEquals(report.channels[1].channel_name, "general"); // 10件（少ない）
});

// activity_percentage が正しく計算されていること
Deno.test("buildJsonReport - activity_percentage calculated", () => {
  const json = buildJsonReport(sampleStats, meta);
  const report = JSON.parse(json);

  // dev-team: 20/30 = 66.7%
  assertEquals(report.channels[0].activity_percentage, 66.7);
  // general: 10/30 = 33.3%
  assertEquals(report.channels[1].activity_percentage, 33.3);
});

// messages が日時の昇順でソートされていること
Deno.test("buildJsonReport - messages sorted by datetime asc", () => {
  const json = buildJsonReport(sampleStats, meta);
  const report = JSON.parse(json);

  // 09:00 の dev-team が先、10:00 の general が後
  assertEquals(report.messages[0].channel_name, "dev-team");
  assertEquals(report.messages[1].channel_name, "general");
});

// 空の統計データの場合、全て0件で返ること
Deno.test("buildJsonReport - empty stats", () => {
  const json = buildJsonReport([], meta);
  const report = JSON.parse(json);

  assertEquals(report.summary.total_messages_sent, 0);
  assertEquals(report.summary.channels_active, 0);
  assertEquals(report.channels.length, 0);
  assertEquals(report.messages.length, 0);
});

// ファイル名が正しい形式で生成されること
Deno.test("buildFileName - correct format", () => {
  assertEquals(
    buildFileName("U001", "2026-03-01", "2026-03-07"),
    "mystats_U001_20260301_20260307.json", // ハイフンなしの日付形式
  );
});
