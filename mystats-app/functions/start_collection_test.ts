// ──────────────────────────────────────────────
// start_collection 関数のテスト
// 収集ジョブの初期化処理を検証する
// ──────────────────────────────────────────────
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import { assertEquals, assertStringIncludes } from "@std/assert";
import StartCollectionHandler from "./start_collection.ts";
import { mockFetch } from "../test_utils/mock_fetch.ts";

const { createContext } = SlackFunctionTester("start_collection_function");

// 異常系: ウォッチチャンネルが未登録の場合
Deno.test("start_collection - no channels registered", async () => {
  using _stub = mockFetch({
    "apps.datastore.query": () => ({ ok: true, items: [] }), // チャンネル0件
  });

  const inputs = { user_id: "U001", period: "today" };
  const { outputs, error } = await StartCollectionHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.success, false);
  assertStringIncludes(outputs!.message!, "登録されていません");
});

// 正常系: today 期間で正常にジョブが作成されること
Deno.test("start_collection - success with today period", async () => {
  const datastorePuts: unknown[] = []; // put の呼び出し回数を追跡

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
      ],
    }),
    "apps.datastore.put": (body: FormData) => {
      const item = body.get("item");
      if (item) datastorePuts.push(JSON.parse(item as string));
      return { ok: true };
    },
    "chat.postMessage": () => ({ ok: true, ts: "1234567890.123456" }), // 進捗メッセージ送信成功
  });

  const inputs = { user_id: "U001", period: "today" };
  const { outputs, error } = await StartCollectionHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.success, true);
  assertStringIncludes(outputs!.message!, "収集ジョブを開始しました");
  // put は2回呼ばれる: ① ジョブ作成 ② progress_ts の更新
  assertEquals(datastorePuts.length, 2);
});

// 異常系: custom 期間で日付が未指定の場合
Deno.test("start_collection - custom period without dates", async () => {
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
      ],
    }),
  });

  // custom を選択したが date_from / date_to が未指定
  const inputs = { user_id: "U001", period: "custom" };
  const { outputs, error } = await StartCollectionHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.success, false);
  assertStringIncludes(outputs!.message!, "期間の指定が不正です");
});

// 異常系: Datastore クエリがエラーを返した場合
Deno.test("start_collection - datastore query error", async () => {
  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: false,
      error: "datastore_error",
    }),
  });

  const inputs = { user_id: "U001", period: "today" };
  const { outputs, error } = await StartCollectionHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.success, false);
  assertStringIncludes(outputs!.message!, "データストアの読み取りに失敗");
});
