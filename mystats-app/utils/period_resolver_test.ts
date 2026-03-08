// ──────────────────────────────────────────────
// period_resolver のテスト
// 期間タイプの日付変換とタイムスタンプ変換を検証する
// ──────────────────────────────────────────────
import { assertEquals, assertThrows } from "@std/assert";
import { periodToTimestamps, resolvePeriod } from "./period_resolver.ts";

// ── resolvePeriod のテスト ──

// today: 今日の日付が from と to の両方に設定されること
Deno.test("resolvePeriod - today", () => {
  const now = new Date("2026-03-05T10:00:00Z");
  const result = resolvePeriod("today", undefined, undefined, now);
  assertEquals(result, { from: "2026-03-05", to: "2026-03-05" });
});

// this_week（木曜日）: 月曜日〜日曜日が正しく計算されること
Deno.test("resolvePeriod - this_week (Thursday)", () => {
  // 2026-03-05 は木曜日
  const now = new Date("2026-03-05T10:00:00Z");
  const result = resolvePeriod("this_week", undefined, undefined, now);
  assertEquals(result, { from: "2026-03-02", to: "2026-03-08" });
});

// this_week（月曜日）: 月曜日自身が from になること
Deno.test("resolvePeriod - this_week (Monday)", () => {
  const now = new Date("2026-03-02T10:00:00Z");
  const result = resolvePeriod("this_week", undefined, undefined, now);
  assertEquals(result, { from: "2026-03-02", to: "2026-03-08" });
});

// this_week（日曜日）: 同じ週の月曜日〜日曜日が返ること
Deno.test("resolvePeriod - this_week (Sunday)", () => {
  const now = new Date("2026-03-08T10:00:00Z");
  const result = resolvePeriod("this_week", undefined, undefined, now);
  assertEquals(result, { from: "2026-03-02", to: "2026-03-08" });
});

// custom: 指定した日付がそのまま返ること
Deno.test("resolvePeriod - custom", () => {
  const result = resolvePeriod("custom", "2026-02-01", "2026-02-28");
  assertEquals(result, { from: "2026-02-01", to: "2026-02-28" });
});

// custom: 日付未指定の場合にエラーがスローされること
Deno.test("resolvePeriod - custom without dates throws", () => {
  assertThrows(
    () => resolvePeriod("custom"),
    Error,
    "custom period requires customFrom and customTo",
  );
});

// ── periodToTimestamps のテスト ──

// ISO 日付が正しい Unix タイムスタンプ（秒）に変換されること
Deno.test("periodToTimestamps", () => {
  const result = periodToTimestamps({
    from: "2026-03-05",
    to: "2026-03-05",
  });
  // 2026-03-05T00:00:00Z = 1772668800（秒）
  assertEquals(result.oldest, "1772668800");
  // 2026-03-05T23:59:59Z = 1772755199（秒）
  assertEquals(result.latest, "1772755199");
});
