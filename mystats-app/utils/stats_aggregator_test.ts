// ──────────────────────────────────────────────
// stats_aggregator のテスト
// メッセージからの統計抽出ロジックを検証する
// ──────────────────────────────────────────────
import { assertEquals } from "@std/assert";
import {
  emptyChannelStats,
  extractStatsFromMessages,
} from "./stats_aggregator.ts";

// ユーザー自身のメッセージがカウントされること
Deno.test("extractStatsFromMessages - own message counted", () => {
  const stats = emptyChannelStats("C001", "general");
  const messages = [
    { user: "U001", ts: "1709700000.000000", text: "Hello world" },
  ];

  extractStatsFromMessages(messages, "U001", stats);

  assertEquals(stats.messages_sent, 1);
  assertEquals(stats.message_details.length, 1);
  assertEquals(stats.message_details[0].text_preview, "Hello world");
  assertEquals(stats.message_details[0].is_thread_reply, false);
});

// subtype 付きメッセージ（channel_join など）はカウントされないこと
Deno.test("extractStatsFromMessages - subtype messages ignored", () => {
  const stats = emptyChannelStats("C001", "general");
  const messages = [
    {
      user: "U001",
      ts: "1709700000.000000",
      text: "joined",
      subtype: "channel_join", // システムメッセージ
    },
  ];

  extractStatsFromMessages(messages, "U001", stats);

  assertEquals(stats.messages_sent, 0); // カウントされない
});

// <@USER_ID> 形式のメンションが検出されること
Deno.test("extractStatsFromMessages - mention detected", () => {
  const stats = emptyChannelStats("C001", "general");
  const messages = [
    { user: "U002", ts: "1709700000.000000", text: "Hey <@U001> check this" },
  ];

  extractStatsFromMessages(messages, "U001", stats);

  assertEquals(stats.mentions_received, 1);
  assertEquals(stats.messages_sent, 0); // 他人のメッセージなのでカウントしない
});

// リアクションの付与（given）と受信（received）が正しくカウントされること
Deno.test("extractStatsFromMessages - reactions given and received", () => {
  const stats = emptyChannelStats("C001", "general");
  const messages = [
    {
      user: "U001", // 自分のメッセージ
      ts: "1709700000.000000",
      text: "My message",
      reactions: [
        { name: "thumbsup", count: 3, users: ["U002", "U003", "U001"] }, // 自分も含む3人がリアクション
      ],
    },
    {
      user: "U002", // 他人のメッセージ
      ts: "1709700001.000000",
      text: "Other message",
      reactions: [
        { name: "heart", count: 1, users: ["U001"] }, // 自分がリアクションした
      ],
    },
  ];

  extractStatsFromMessages(messages, "U001", stats);

  assertEquals(stats.reactions_given, 2); // thumbsup(自分のmsg) + heart(他人のmsg)
  assertEquals(stats.reactions_received, 3); // 自分のメッセージに3つのリアクション
});

// スレッドの reply_users にユーザーが含まれている場合にカウントされること
Deno.test("extractStatsFromMessages - thread participation", () => {
  const stats = emptyChannelStats("C001", "general");
  const messages = [
    {
      user: "U002", // 親メッセージは他人
      ts: "1709700000.000000",
      thread_ts: "1709700000.000000",
      text: "Thread parent",
      reply_users: ["U001", "U003"], // U001 がスレッドに参加
    },
  ];

  extractStatsFromMessages(messages, "U001", stats);

  assertEquals(stats.thread_participations, 1);
});

// ファイル添付メッセージのカウント
Deno.test("extractStatsFromMessages - files shared", () => {
  const stats = emptyChannelStats("C001", "general");
  const messages = [
    {
      user: "U001",
      ts: "1709700000.000000",
      text: "Here are files",
      files: [{ id: "F001" }, { id: "F002" }], // 2ファイル添付
    },
  ];

  extractStatsFromMessages(messages, "U001", stats);

  assertEquals(stats.files_shared, 2);
  assertEquals(stats.message_details[0].has_file, true);
});

// スレッド返信の検出（thread_ts が自身の ts と異なる場合）
Deno.test("extractStatsFromMessages - thread reply detected", () => {
  const stats = emptyChannelStats("C001", "general");
  const messages = [
    {
      user: "U001",
      ts: "1709700001.000000", // 自身の ts
      thread_ts: "1709700000.000000", // 親メッセージの ts（異なる = 返信）
      text: "Reply",
    },
  ];

  extractStatsFromMessages(messages, "U001", stats);

  assertEquals(stats.messages_sent, 1);
  assertEquals(stats.message_details[0].is_thread_reply, true);
});

// 複数回の呼び出しで統計が累積されること（ページネーション対応の確認）
Deno.test("extractStatsFromMessages - accumulates across calls", () => {
  const stats = emptyChannelStats("C001", "general");

  // 1回目の呼び出し
  extractStatsFromMessages(
    [{ user: "U001", ts: "1709700000.000000", text: "First" }],
    "U001",
    stats,
  );
  // 2回目の呼び出し（同じ stats オブジェクトに蓄積）
  extractStatsFromMessages(
    [{ user: "U001", ts: "1709700001.000000", text: "Second" }],
    "U001",
    stats,
  );

  assertEquals(stats.messages_sent, 2); // 合計2件
  assertEquals(stats.message_details.length, 2);
});
