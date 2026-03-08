// ──────────────────────────────────────────────
// export_data 関数のテスト
// ジョブデータのエクスポート処理を検証する
// ──────────────────────────────────────────────
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import { assertEquals, assertStringIncludes } from "@std/assert";
import ExportDataHandler from "./export_data.ts";
import { mockFetch } from "../test_utils/mock_fetch.ts";
import { makeJobWithStats } from "../test_utils/fixtures.ts";

const { createContext } = SlackFunctionTester("export_data_function");

// 正常系: 統計データありのジョブをエクスポートできること
Deno.test("export_data - success", async () => {
  using _stub = mockFetch({
    "apps.datastore.get": () => ({
      ok: true,
      item: makeJobWithStats(), // 統計データ付きのモックジョブ
    }),
    "users.info": () => ({
      ok: true,
      user: { real_name: "Test User", name: "testuser" },
    }),
    "auth.test": () => ({
      ok: true,
      team_id: "T001",
    }),
    "files.getUploadURLExternal": () => ({
      ok: true,
      upload_url: "https://files.slack.com/upload/test",
      file_id: "F001",
    }),
    "files.completeUploadExternal": () => ({ ok: true }),
    "apps.datastore.put": () => ({ ok: true }),
  });

  const inputs = { job_id: "U001_1709700000000" };
  const { outputs, error } = await ExportDataHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.success, true);
  assertStringIncludes(outputs!.summary!, "データ収集が完了しました");
  assertStringIncludes(
    outputs!.summary!,
    "mystats_U001_20260301_20260307.json", // ファイル名が含まれること
  );
});

// 異常系: ジョブが見つからない場合
Deno.test("export_data - job not found", async () => {
  using _stub = mockFetch({
    "apps.datastore.get": () => ({
      ok: false,
      error: "datastore_error",
    }),
  });

  const inputs = { job_id: "nonexistent" };
  const { outputs, error } = await ExportDataHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.success, false);
  assertStringIncludes(outputs!.summary!, "ジョブの取得に失敗");
});

// 異常系: completed_stats が空（エクスポートデータなし）の場合
Deno.test("export_data - empty stats", async () => {
  const emptyJob = makeJobWithStats();
  emptyJob.completed_stats = "[]"; // 統計データを空にする

  using _stub = mockFetch({
    "apps.datastore.get": () => ({
      ok: true,
      item: emptyJob,
    }),
  });

  const inputs = { job_id: "U001_1709700000000" };
  const { outputs, error } = await ExportDataHandler(
    createContext({ inputs }),
  );

  assertEquals(error, undefined);
  assertEquals(outputs!.success, false);
  assertStringIncludes(outputs!.summary!, "データがありません");
});
