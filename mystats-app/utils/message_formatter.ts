// ──────────────────────────────────────────────
// メッセージフォーマッター
// ユーザーに DM で送信するメッセージの文字列を組み立てる
// 進捗状況、完了サマリー、エラー、チャンネル管理の結果メッセージを統一的にフォーマット
// ──────────────────────────────────────────────
import type { ChannelStats } from "./stats_aggregator.ts";
import { calculateTotals } from "./stats_helpers.ts";

// 区切り線に使う全角罫線（━）を36個並べたもの
const SEPARATOR = "\u2501".repeat(36);
// 1ユーザーが登録できるチャンネル数の上限（表示用）
const MAX_CHANNELS = 10;

// ── 進捗メッセージ ──────────────────────────

// formatProgressStart の入力パラメータ
export interface ProgressStartParams {
  periodFrom: string; // 収集期間の開始日
  periodTo: string; // 収集期間の終了日
  channelNames: string[]; // 対象チャンネル名の配列
  estimatedTime: string; // 推定所要時間（例: "約3時間"）
}

/**
 * データ収集開始時の進捗メッセージを生成する
 * 最初のチャンネルを「処理中」、残りを「待機中」で表示
 */
export function formatProgressStart(params: ProgressStartParams): string {
  // 各チャンネルの状態表示行を生成
  const channelLines = params.channelNames.map(
    (name, i) =>
      i === 0
        // 最初のチャンネルだけ「処理中」アイコンを表示
        ? `  #${name} ......... :arrows_counterclockwise: 処理中 (1/${params.channelNames.length})`
        : `  #${name} ......... 待機中`,
  );

  return [
    `*MyStats*`,
    SEPARATOR,
    `:hourglass_flowing_sand: データ収集を開始しました`,
    `  期間: ${params.periodFrom} 〜 ${params.periodTo}`,
    `  対象チャンネル: ${params.channelNames.length}件`,
    "",
    "進捗状況:",
    ...channelLines,
    "",
    `予想所要時間: ${params.estimatedTime}`,
    `バックグラウンドで処理中です。完了後に通知します。`,
    SEPARATOR,
  ].join("\n");
}

// formatProgressUpdate の入力パラメータ
export interface ProgressUpdateParams {
  periodFrom: string;
  periodTo: string;
  channelNames: string[]; // 全チャンネル名
  currentIndex: number; // 現在処理中のチャンネルインデックス
  completedMessageCounts: number[]; // 完了済みチャンネルのメッセージ件数
}

/**
 * 処理途中の進捗更新メッセージを生成する
 * 完了チャンネルは件数付き、処理中は回転アイコン、未処理は「待機中」で表示
 */
export function formatProgressUpdate(params: ProgressUpdateParams): string {
  const channelLines = params.channelNames.map((name, i) => {
    if (i < params.currentIndex) {
      // 完了済みチャンネル: チェックマーク + メッセージ件数
      const count = params.completedMessageCounts[i] ?? 0;
      return `  #${name} ......... :white_check_mark: 完了 (${count}件)`;
    }
    if (i === params.currentIndex) {
      // 現在処理中のチャンネル: 回転アイコン + 進捗番号
      return `  #${name} ......... :arrows_counterclockwise: 処理中 (${
        i + 1
      }/${params.channelNames.length})`;
    }
    // 未処理のチャンネル
    return `  #${name} ......... 待機中`;
  });

  return [
    `*MyStats*`,
    SEPARATOR,
    `:hourglass_flowing_sand: データ収集中...`,
    `  期間: ${params.periodFrom} 〜 ${params.periodTo}`,
    "",
    "進捗状況:",
    ...channelLines,
    SEPARATOR,
  ].join("\n");
}

// ── 完了サマリー ──────────────────────────

// formatCompletionSummary の入力パラメータ
export interface CompletionParams {
  periodFrom: string;
  periodTo: string;
  stats: ChannelStats[]; // 全チャンネルの統計情報
  filename: string; // 出力ファイル名
  exportSuccess: boolean; // ファイルアップロードが成功したかどうか
}

/**
 * データ収集完了時のサマリーメッセージを生成する
 * 統計の合計値、チャンネル別の棒グラフ、ファイル添付状態を表示
 */
export function formatCompletionSummary(params: CompletionParams): string {
  const { stats, periodFrom, periodTo, filename, exportSuccess } = params;

  // 全チャンネルの統計を合計
  const {
    totalMessages,
    totalMentions,
    totalReactionsGiven,
    totalReactionsReceived,
    totalThreads,
    totalFiles,
  } = calculateTotals(stats);

  // ── チャンネル別の棒グラフを生成 ──
  // メッセージ数が0のチャンネルは除外し、降順ソート
  const sorted = [...stats]
    .filter((ch) => ch.messages_sent > 0)
    .sort((a, b) => b.messages_sent - a.messages_sent);
  const maxMessages = sorted.length > 0 ? sorted[0].messages_sent : 0;
  const BAR_WIDTH = 10; // 棒グラフの最大幅（文字数）

  const channelBars = sorted.map((ch) => {
    // メッセージ数の比率に応じて棒の長さを計算
    const filled = maxMessages > 0
      ? Math.round((ch.messages_sent / maxMessages) * BAR_WIDTH)
      : 0;
    // █（塗りつぶし）と ░（空白）を組み合わせて棒グラフを描画
    const bar = "\u2588".repeat(filled) + "\u2591".repeat(BAR_WIDTH - filled);
    const name = `#${ch.channel_name}`.padEnd(14); // チャンネル名を14文字に揃える
    return `     ${name} ${bar}  ${ch.messages_sent}件`;
  });

  // ── サマリー本文を組み立て ──
  const summaryLines = [
    `*MyStats*`,
    SEPARATOR,
    `:white_check_mark: データ収集が完了しました`,
    "",
    `*収集サマリー（${periodFrom} 〜 ${periodTo}）*`,
    "",
    `  送信メッセージ数:     ${totalMessages}件`,
    `  メンション受信数:      ${totalMentions}件`,
    `  リアクション:         ${totalReactionsReceived}件もらった / ${totalReactionsGiven}件あげた`,
    `  スレッド参加数:       ${totalThreads}件`,
    `  ファイル共有数:        ${totalFiles}件`,
  ];

  // 棒グラフがある場合（メッセージ送信のあるチャンネルがある場合）
  if (channelBars.length > 0) {
    summaryLines.push("", "  チャンネル別活動:", ...channelBars);
  }

  summaryLines.push("");

  // ファイルアップロードの結果に応じたメッセージ
  if (exportSuccess) {
    summaryLines.push(
      `JSONファイル (\`${filename}\`) をこのDMに添付しました。`,
      `ダウンロードしてご利用ください。`,
    );
  } else {
    summaryLines.push(
      `:warning: ファイルアップロードに失敗しました。再度お試しください。`,
    );
  }

  summaryLines.push(SEPARATOR);
  return summaryLines.join("\n");
}

// ── エラーメッセージ ──────────────────────

/**
 * ジョブタイムアウトエラーのメッセージ
 * 24時間以内に全チャンネルの処理が完了しなかった場合に使用
 */
export function formatTimeoutError(): string {
  return [
    `*MyStats*`,
    SEPARATOR,
    `:x: データ収集がタイムアウトしました（24時間超過）。`,
    `再度お試しください。`,
    SEPARATOR,
  ].join("\n");
}

/**
 * Slack API エラーのメッセージ
 * conversations.history などの API 呼び出しが致命的に失敗した場合に使用
 */
export function formatApiError(error: string): string {
  return [
    `*MyStats*`,
    SEPARATOR,
    `:x: データ収集中にエラーが発生しました`,
    "",
    `エラー内容: ${error}`,
    SEPARATOR,
  ].join("\n");
}

/**
 * ファイルアップロードエラーのメッセージ（短縮版）
 */
export function formatUploadError(): string {
  return `:warning: データ収集は完了しましたが、ファイルアップロードに失敗しました。`;
}

/**
 * ウォッチチャンネル未登録エラーのメッセージ
 * データ収集開始時にチャンネルが1つも登録されていない場合に使用
 */
export function formatNoChannelsError(): string {
  return [
    `*MyStats*`,
    SEPARATOR,
    `ウォッチチャンネルが登録されていません。`,
    "",
    `先に「チャンネルの管理」からデータ収集対象の`,
    `チャンネルを追加してください。`,
    SEPARATOR,
  ].join("\n");
}

/**
 * チャンネル登録上限エラーのメッセージ
 * 最大10件を超えて追加しようとした場合に使用
 */
export function formatChannelLimitError(current: number): string {
  return [
    `*MyStats*`,
    SEPARATOR,
    `ウォッチチャンネルは最大${MAX_CHANNELS}件までです。`,
    `現在: ${current}件`,
    "",
    `不要なチャンネルを削除してから追加してください。`,
    SEPARATOR,
  ].join("\n");
}

// ── チャンネル管理メッセージ ──────────────

/**
 * チャンネル追加成功のメッセージ
 * Bot をチャンネルに招待する必要がある旨も案内する
 */
export function formatChannelAdded(
  channelName: string,
  newCount: number,
): string {
  return [
    `*MyStats*`,
    `チャンネル #${channelName} をウォッチ対象に追加しました。`,
    `現在の登録数: ${newCount}/${MAX_CHANNELS}件`,
    "",
    `:information_source: データ収集にはBotのチャンネル参加が必要です。`,
    `対象チャンネルで \`/invite @MyStats\` を実行してください。`,
  ].join("\n");
}

/**
 * チャンネル削除成功のメッセージ
 */
export function formatChannelRemoved(
  currentCount: number | string,
): string {
  return [
    `*MyStats*`,
    `ウォッチ対象からチャンネルを削除しました。`,
    `現在の登録数: ${currentCount}/${MAX_CHANNELS}件`,
  ].join("\n");
}

/**
 * 登録チャンネル一覧のメッセージ
 * チャンネルが0件の場合は登録を促すメッセージを返す
 */
export function formatChannelList(
  channels: Array<{ channel_name: string; added_at: string }>,
): string {
  // 登録チャンネルが0件の場合
  if (channels.length === 0) {
    return [
      `*MyStats*`,
      SEPARATOR,
      `ウォッチチャンネルが登録されていません。`,
      "",
      `「チャンネルを追加する」から登録してください。`,
      SEPARATOR,
    ].join("\n");
  }

  // 番号付きリストでチャンネル名と登録日を表示
  const lines = channels.map(
    (ch, i) => `  ${i + 1}. #${ch.channel_name} — 登録日: ${ch.added_at}`,
  );

  return [
    `*MyStats*`,
    SEPARATOR,
    `ウォッチチャンネル一覧（${channels.length}/${MAX_CHANNELS}件）`,
    "",
    ...lines,
    SEPARATOR,
  ].join("\n");
}
