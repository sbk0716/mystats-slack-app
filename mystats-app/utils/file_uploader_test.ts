// ──────────────────────────────────────────────
// file_uploader のテスト
// 3ステップアップロード、フォールバック、コンテンツ切り詰めを検証する
// ──────────────────────────────────────────────
import { assertEquals, assertStringIncludes } from "@std/assert";
import { mockFetch } from "../test_utils/mock_fetch.ts";
import { uploadFileToSlack } from "./file_uploader.ts";

/**
 * テスト用の Slack API クライアントモックを作成する
 * Proxy を使って、client.files.getUploadURLExternal() のような
 * ネストしたメソッド呼び出しをハンドリングする
 */
// deno-lint-ignore no-explicit-any
function makeClient(handlers: Record<string, any>) {
  // deno-lint-ignore no-explicit-any
  return new Proxy({} as any, {
    get: (_target, prop: string) => {
      if (handlers[prop]) return handlers[prop];
      // ネストされたプロパティ（例: files.getUploadURLExternal）を処理
      // deno-lint-ignore no-explicit-any
      return new Proxy({} as any, {
        get: (_t, method: string) => {
          const key = `${prop}.${method}`; // "files.getUploadURLExternal" 形式
          return handlers[key] ?? (() => ({ ok: false, error: "unhandled" }));
        },
      });
    },
  });
}

// 正常系: 3ステップアップロードが成功し、permalink が DM で送信されること
Deno.test("file_uploader - success (3-step upload)", async () => {
  const messages: string[] = []; // 送信されたメッセージを追跡

  using _stub = mockFetch({}); // ファイルアップロード用の fetch モック

  const client = makeClient({
    "files.getUploadURLExternal": () => ({
      ok: true,
      upload_url: "https://files.slack.com/upload/test",
      file_id: "F001",
    }),
    "files.completeUploadExternal": () => ({
      ok: true,
      files: [{ permalink: "https://slack.com/files/F001" }],
    }),
    "chat.postMessage": ({ text }: { text: string }) => {
      messages.push(text);
      return { ok: true };
    },
  });

  await uploadFileToSlack(client, "U001", "test.json", '{"data": true}');

  assertEquals(messages.length, 1);
  assertStringIncludes(messages[0], "https://slack.com/files/F001"); // permalink が含まれる
});

// フォールバック: Step 1 が失敗した場合、コードブロックで送信されること
Deno.test("file_uploader - step 1 failure (fallback to code block)", async () => {
  const messages: string[] = [];

  using _stub = mockFetch({});

  const client = makeClient({
    "files.getUploadURLExternal": () => ({
      ok: false,
      error: "not_allowed", // アップロード API が使えない
    }),
    "chat.postMessage": ({ text }: { text: string }) => {
      messages.push(text);
      return { ok: true };
    },
  });

  await uploadFileToSlack(client, "U001", "test.json", '{"data": true}');

  assertEquals(messages.length, 1);
  assertStringIncludes(messages[0], "test.json"); // ファイル名が含まれる
  assertStringIncludes(messages[0], "```"); // コードブロックで送信
});

// フォールバック: 長いコンテンツが3000文字で切り詰められること
Deno.test("file_uploader - content truncated when too long", async () => {
  const messages: string[] = [];

  using _stub = mockFetch({});

  const client = makeClient({
    "files.getUploadURLExternal": () => ({
      ok: false,
      error: "not_allowed",
    }),
    "chat.postMessage": ({ text }: { text: string }) => {
      messages.push(text);
      return { ok: true };
    },
  });

  const longContent = "x".repeat(4000); // 4000文字のコンテンツ
  await uploadFileToSlack(client, "U001", "test.json", longContent);

  assertEquals(messages.length, 1);
  assertStringIncludes(messages[0], "(truncated)"); // 切り詰め表示
});
