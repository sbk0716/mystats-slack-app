// ──────────────────────────────────────────────
// process_job_step 関数のテスト
// ジョブの取得、タイムアウト、チャンネル処理、ページネーション、
// エラーハンドリング、レートリミットリトライを検証する
// ──────────────────────────────────────────────
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import { assertEquals } from "@std/assert";
import ProcessJobStepHandler from "./process_job_step.ts";
import { mockFetch } from "../test_utils/mock_fetch.ts";
import { makeJob } from "../test_utils/fixtures.ts";

const { createContext } = SlackFunctionTester("process_job_step_function");

// 処理対象のジョブがない場合は何もしない
Deno.test("process_job_step - no jobs", async () => {
  using _stub = mockFetch({
    "apps.datastore.query": () => ({ ok: true, items: [] }),
  });

  const { outputs, error } = await ProcessJobStepHandler(
    createContext({ inputs: {} }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.processed, false); // 処理なし
});

// 24時間超過のジョブはタイムアウトで FAILED になる
Deno.test("process_job_step - timeout job", async () => {
  // 25時間前に作成されたジョブ
  const oldDate = new Date();
  oldDate.setHours(oldDate.getHours() - 25);

  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [makeJob({ created_at: oldDate.toISOString() })],
    }),
    "apps.datastore.put": () => ({ ok: true }),
    "chat.postMessage": () => ({ ok: true }),
  });

  const { outputs, error } = await ProcessJobStepHandler(
    createContext({ inputs: {} }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.processed, true);
});

// 1チャンネルの処理が正常に完了すること
Deno.test("process_job_step - single channel complete", async () => {
  const putItems: unknown[] = []; // Datastore put の呼び出しを追跡

  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [makeJob()],
    }),
    "conversations.info": () => ({
      ok: true,
      channel: { name: "general" },
    }),
    "conversations.history": () => ({
      ok: true,
      messages: [
        { user: "U001", ts: "1709700000.000000", text: "Hello" }, // ユーザー自身のメッセージ
        { user: "U002", ts: "1709700001.000000", text: "Hey <@U001>" }, // 他ユーザーからのメンション
      ],
    }),
    "apps.datastore.put": (body: FormData) => {
      const item = body.get("item");
      if (item) putItems.push(JSON.parse(item as string));
      return { ok: true };
    },
    "chat.postMessage": () => ({ ok: true }),
  });

  const { outputs, error } = await ProcessJobStepHandler(
    createContext({ inputs: {} }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.processed, true);

  // 最後の put でステータスが completed になっていること
  const lastPut = putItems[putItems.length - 1] as Record<string, unknown>;
  assertEquals(lastPut.status, "completed");
});

// ページネーションで複数ページを処理できること
Deno.test("process_job_step - pagination processes all pages", async () => {
  const putItems: unknown[] = [];
  let historyCallCount = 0; // history API の呼び出し回数を追跡

  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [makeJob()],
    }),
    "conversations.info": () => ({
      ok: true,
      channel: { name: "general" },
    }),
    "conversations.history": () => {
      historyCallCount++;
      if (historyCallCount === 1) {
        // 1ページ目: next_cursor ありで「まだ次のページがある」ことを示す
        return {
          ok: true,
          messages: [
            { user: "U001", ts: "1709700000.000000", text: "Message 1" },
          ],
          has_more: true,
          response_metadata: { next_cursor: "cursor_abc123" },
        };
      }
      // 2ページ目: next_cursor なしで「最後のページ」
      return {
        ok: true,
        messages: [
          { user: "U001", ts: "1709700001.000000", text: "Message 2" },
        ],
      };
    },
    "apps.datastore.put": (body: FormData) => {
      const item = body.get("item");
      if (item) putItems.push(JSON.parse(item as string));
      return { ok: true };
    },
    "chat.postMessage": () => ({ ok: true }),
  });

  const { outputs, error } = await ProcessJobStepHandler(
    createContext({ inputs: {} }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.processed, true);

  // 2ページ分の API 呼び出しがあり、ジョブが完了していること
  assertEquals(historyCallCount, 2);
  const lastPut = putItems[putItems.length - 1] as Record<string, unknown>;
  assertEquals(lastPut.status, "completed");
});

// channel_not_found エラーのチャンネルはスキップして処理を続行する
Deno.test("process_job_step - channel not found skip", async () => {
  const putItems: unknown[] = [];

  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [makeJob()],
    }),
    "conversations.info": () => ({
      ok: true,
      channel: { name: "general" },
    }),
    "conversations.history": () => ({
      ok: false,
      error: "channel_not_found", // チャンネルが見つからない
    }),
    "apps.datastore.put": (body: FormData) => {
      const item = body.get("item");
      if (item) putItems.push(JSON.parse(item as string));
      return { ok: true };
    },
    "chat.postMessage": () => ({ ok: true }),
  });

  const { outputs, error } = await ProcessJobStepHandler(
    createContext({ inputs: {} }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.processed, true);

  // 1チャンネルしかないのでスキップ後に完了
  const lastPut = putItems[putItems.length - 1] as Record<string, unknown>;
  assertEquals(lastPut.status, "completed");
});

// レートリミット発生時にリトライして処理を完了できること
Deno.test("process_job_step - ratelimited retries then completes", async () => {
  let historyCallCount = 0;

  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [makeJob()],
    }),
    "conversations.info": () => ({
      ok: true,
      channel: { name: "general" },
    }),
    "conversations.history": () => {
      historyCallCount++;
      if (historyCallCount === 1) {
        return { ok: false, error: "ratelimited" }; // 1回目はレートリミット
      }
      // 2回目以降は成功
      return {
        ok: true,
        messages: [
          { user: "U001", ts: "1709700000.000000", text: "Hello" },
        ],
      };
    },
    "apps.datastore.put": () => ({ ok: true }),
    "chat.postMessage": () => ({ ok: true }),
  });

  const { outputs, error } = await ProcessJobStepHandler(
    createContext({ inputs: {} }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.processed, true);
  assertEquals(historyCallCount, 2); // リトライ1回 + 成功1回
});

// 複数チャンネルが1回の実行で全て完了すること
Deno.test("process_job_step - multi-channel all complete", async () => {
  const putItems: unknown[] = [];

  using _stub = mockFetch({
    "apps.datastore.query": () => ({
      ok: true,
      items: [makeJob({
        channel_ids: JSON.stringify(["C001", "C002"]), // 2チャンネル
      })],
    }),
    "conversations.info": () => ({
      ok: true,
      channel: { name: "general" },
    }),
    "conversations.history": () => ({
      ok: true,
      messages: [
        { user: "U001", ts: "1709700000.000000", text: "Done" },
      ],
    }),
    "apps.datastore.put": (body: FormData) => {
      const item = body.get("item");
      if (item) putItems.push(JSON.parse(item as string));
      return { ok: true };
    },
    "chat.postMessage": () => ({ ok: true }),
  });

  const { outputs, error } = await ProcessJobStepHandler(
    createContext({ inputs: {} }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.processed, true);

  // 全チャンネル処理完了
  const lastPut = putItems[putItems.length - 1] as Record<string, unknown>;
  assertEquals(lastPut.status, "completed");
});
