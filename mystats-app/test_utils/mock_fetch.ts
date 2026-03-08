// ──────────────────────────────────────────────
// fetch モック
// テスト中の Slack API 呼び出しをインターセプトし、
// 指定されたレスポンスを返すスタブを作成する
// ──────────────────────────────────────────────
import { stub } from "@std/testing/mock";

/**
 * globalThis.fetch をスタブに差し替え、Slack API 呼び出しをモックする
 *
 * handlers には API メソッド名（例: "apps.datastore.query"）をキーに、
 * レスポンスを返す関数を指定する
 *
 * Slack API 以外の URL（ファイルアップロード先など）は 200 OK を返す
 *
 * `using` 構文を使うことで、スコープ終了時に自動的にスタブが解除される
 *
 * @example
 * ```ts
 * using _stub = mockFetch({
 *   "apps.datastore.query": () => ({ ok: true, items: [] }),
 *   "chat.postMessage": () => ({ ok: true }),
 * });
 * ```
 */
export function mockFetch(
  handlers: Record<string, (body: FormData) => unknown>,
) {
  return stub(
    globalThis, // グローバルの fetch を差し替え
    "fetch",
    async (url: string | URL | Request, options?: RequestInit) => {
      // URL が Request オブジェクトの場合もあるので正規化
      const request = url instanceof Request ? url : new Request(url, options);
      const urlStr = request.url;

      // Slack API 以外の URL（ファイルアップロード先）は 200 OK を返す
      if (!urlStr.startsWith("https://slack.com/api/")) {
        return new Response("ok", { status: 200 });
      }

      // URL から API メソッド名を抽出（例: "apps.datastore.query"）
      const apiMethod = urlStr.replace("https://slack.com/api/", "");
      // リクエストボディを FormData として取得
      const body = await request.formData();
      // ハンドラーが登録されていれば呼び出し、なければエラーレスポンス
      const handler = handlers[apiMethod];
      const result = handler
        ? handler(body)
        : { ok: false, error: "unhandled_api" };
      return new Response(JSON.stringify(result), { status: 200 });
    },
  );
}
