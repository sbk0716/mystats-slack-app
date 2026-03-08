// ──────────────────────────────────────────────
// 期間リゾルバー
// 期間タイプ（today / this_week / custom）を具体的な日付範囲に変換する
// また、ISO 日付を Slack API 用の Unix タイムスタンプに変換する
// ──────────────────────────────────────────────

// 日付範囲を表すインターフェース
export interface Period {
  from: string; // 開始日（ISO 8601 形式: YYYY-MM-DD）
  to: string; // 終了日（ISO 8601 形式: YYYY-MM-DD）
}

/**
 * 期間タイプを具体的な日付範囲に変換する
 *
 * - "today": 今日の日付（from と to が同じ）
 * - "this_week": 今週の月曜日〜日曜日
 * - "custom": ユーザーが指定した日付をそのまま使用
 *
 * @param type 期間タイプ
 * @param customFrom カスタム期間の開始日（custom の場合のみ必須）
 * @param customTo カスタム期間の終了日（custom の場合のみ必須）
 * @param now テスト用の現在日時（省略時は new Date()）
 */
export function resolvePeriod(
  type: "today" | "this_week" | "custom",
  customFrom?: string,
  customTo?: string,
  now?: Date,
): Period {
  const today = now ?? new Date();

  if (type === "today") {
    // 今日の日付を from と to 両方に設定（1日分のデータ）
    const dateStr = formatDate(today);
    return { from: dateStr, to: dateStr };
  }

  if (type === "this_week") {
    // 今週の月曜日〜日曜日を計算
    const day = today.getDay(); // 0=日, 1=月, ..., 6=土
    // 月曜日までのオフセットを計算
    // 日曜日(0)の場合は -6（先週の月曜日ではなく今週の月曜日にする）
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const monday = new Date(today);
    monday.setDate(today.getDate() + mondayOffset);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6); // 月曜日 + 6日 = 日曜日
    return { from: formatDate(monday), to: formatDate(sunday) };
  }

  // custom: ユーザー指定の日付をそのまま使用
  if (!customFrom || !customTo) {
    throw new Error("custom period requires customFrom and customTo");
  }
  return { from: customFrom, to: customTo };
}

/**
 * ISO 日付範囲を Slack API の conversations.history 用 Unix タイムスタンプに変換する
 * from は当日の 00:00:00 UTC、to は当日の 23:59:59 UTC として計算
 *
 * @returns oldest: 開始タイムスタンプ（秒）、latest: 終了タイムスタンプ（秒）
 */
export function periodToTimestamps(
  period: Period,
): { oldest: string; latest: string } {
  const fromDate = new Date(`${period.from}T00:00:00Z`); // 開始日の 00:00:00 UTC
  const toDate = new Date(`${period.to}T23:59:59Z`); // 終了日の 23:59:59 UTC
  return {
    oldest: String(Math.floor(fromDate.getTime() / 1000)), // ミリ秒 → 秒に変換
    latest: String(Math.floor(toDate.getTime() / 1000)),
  };
}

/**
 * Date オブジェクトを "YYYY-MM-DD" 形式の文字列に変換する
 * ローカルタイムゾーンの日付を使用する
 */
function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0"); // 月は 0 始まりなので +1
  const d = String(date.getDate()).padStart(2, "0"); // 日を 2 桁にゼロ埋め
  return `${y}-${m}-${d}`;
}
