// ──────────────────────────────────────────────
// manage_channels 関数のテスト
// チャンネルの追加・削除・一覧表示の各操作を検証する
// ──────────────────────────────────────────────
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import { assertEquals, assertStringIncludes } from "@std/assert";
import ManageChannelsHandler from "./manage_channels.ts";
import { mockFetch } from "../test_utils/mock_fetch.ts";

// テスト用のコンテキストファクトリ（関数名を指定して作成）
const { createContext } = SlackFunctionTester("manage_channels_function");

// ── 追加操作のテスト ──

// 正常系: チャンネルを正常に追加できること
Deno.test("manage_channels - add success", async () => {
  // Datastore が空（既存チャンネルなし）、conversations.info と put が成功する設定
  using _stub = mockFetch({
    "apps.datastore.query": () => ({ ok: true, items: [] }),
    "conversations.info": () => ({
      ok: true,
      channel: { name: "general" },
    }),
    "apps.datastore.put": () => ({ ok: true }),
  });

  const inputs = {
    user_id: "U001",
    operation: "add",
    target_channel_id: "C001",
  };
  const { outputs, error } = await ManageChannelsHandler(
    createContext({ inputs }),
  );

  // エラーなし、チャンネル名と件数が含まれること
  assertEquals(error, undefined);
  assertStringIncludes(outputs!.message, "#general");
  assertStringIncludes(outputs!.message, "追加しました");
  assertStringIncludes(outputs!.message, "1/10件");
});

// 異常系: 上限（10件）を超えて追加しようとした場合
Deno.test("manage_channels - add exceeds limit", async () => {
  // 既に10件のチャンネルが登録されている状態をモック
  const items = Array.from({ length: 10 }, (_, i) => ({
    id: `U001_C${i}`,
    user_id: "U001",
    channel_id: `C${i}`,
    channel_name: `ch${i}`,
    added_at: "2026-03-01",
  }));

  using _stub = mockFetch({
    "apps.datastore.query": () => ({ ok: true, items }),
  });

  const inputs = {
    user_id: "U001",
    operation: "add",
    target_channel_id: "C999",
  };
  const { outputs, error } = await ManageChannelsHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertStringIncludes(outputs!.message, "最大10件まで");
});

// 異常系: 同じチャンネルを重複して追加しようとした場合
Deno.test("manage_channels - add duplicate", async () => {
  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [{
        id: "U001_C001",
        user_id: "U001",
        channel_id: "C001",
        channel_name: "general",
        added_at: "2026-03-01",
      }],
    }),
  });

  const inputs = {
    user_id: "U001",
    operation: "add",
    target_channel_id: "C001",
  };
  const { outputs, error } = await ManageChannelsHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertStringIncludes(outputs!.message, "既にウォッチ対象");
});

// ── 削除操作のテスト ──

// 正常系: チャンネルを正常に削除できること
Deno.test("manage_channels - remove success", async () => {
  using _stub = mockFetch({
    "apps.datastore.delete": () => ({ ok: true }),
    "apps.datastore.query": () => ({ ok: true, items: [] }), // 削除後の残数取得用
  });

  const inputs = {
    user_id: "U001",
    operation: "remove",
    target_channel_id: "C001",
  };
  const { outputs, error } = await ManageChannelsHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertStringIncludes(outputs!.message, "削除しました");
  assertStringIncludes(outputs!.message, "0/10件");
});

// ── 一覧操作のテスト ──

// 正常系: 登録済みチャンネルが一覧表示されること
Deno.test("manage_channels - list with channels", async () => {
  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [
        {
          id: "U001_C001",
          user_id: "U001",
          channel_id: "C001",
          channel_name: "general",
          added_at: "2026-03-01",
        },
        {
          id: "U001_C002",
          user_id: "U001",
          channel_id: "C002",
          channel_name: "dev-team",
          added_at: "2026-03-02",
        },
      ],
    }),
  });

  const inputs = { user_id: "U001", operation: "list" };
  const { outputs, error } = await ManageChannelsHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertStringIncludes(outputs!.message, "2/10件");
  assertStringIncludes(outputs!.message, "#general");
  assertStringIncludes(outputs!.message, "#dev-team");
});

// 正常系: チャンネル未登録時のメッセージ
Deno.test("manage_channels - list empty", async () => {
  using _stub = mockFetch({
    "apps.datastore.query": () => ({ ok: true, items: [] }),
  });

  const inputs = { user_id: "U001", operation: "list" };
  const { outputs, error } = await ManageChannelsHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertStringIncludes(outputs!.message, "登録されていません");
});

// ── バリデーションのテスト ──

// 異常系: 追加操作でチャンネルが未選択の場合
Deno.test("manage_channels - add without channel", async () => {
  using _stub = mockFetch({});

  const inputs = { user_id: "U001", operation: "add" };
  const { outputs, error } = await ManageChannelsHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertStringIncludes(outputs!.message, "チャンネルを選択");
});
