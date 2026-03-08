// ──────────────────────────────────────────────
// JSON レポートビルダー
// 収集した統計データを構造化された JSON レポートに変換する
// レポートは meta（メタ情報）、summary（合計）、channels（チャンネル別）、messages（メッセージ詳細）で構成
// ──────────────────────────────────────────────
import type { ChannelStats } from "./stats_aggregator.ts";
import { calculateTotals } from "./stats_helpers.ts";

// レポートのメタ情報に含める追加データ
export interface ReportMeta {
  user_id: string; // ユーザーの Slack ID
  user_name: string; // ユーザーの表示名
  workspace_id: string; // ワークスペース（チーム）の ID
  period_from: string; // 収集期間の開始日
  period_to: string; // 収集期間の終了日
}

/**
 * 統計データから JSON レポート文字列を生成する
 *
 * レポート構造:
 * - meta: アプリバージョン、生成日時、ユーザー情報、期間情報
 * - summary: 全チャンネルの合計統計
 * - channels: チャンネル別の統計（メッセージ数降順、活動割合付き）
 * - messages: 全メッセージの詳細リスト（日時昇順）
 */
export function buildJsonReport(
  completedStats: ChannelStats[],
  meta: ReportMeta,
): string {
  // 全チャンネルの統計を合計
  const {
    totalMessages,
    totalMentions,
    totalReactionsGiven,
    totalReactionsReceived,
    totalThreads,
    totalFiles,
    channelsActive,
  } = calculateTotals(completedStats);

  // チャンネル別統計をメッセージ数降順でソートし、活動割合を付加
  const channels = completedStats
    .map((ch) => ({
      channel_id: ch.channel_id,
      channel_name: ch.channel_name,
      messages_sent: ch.messages_sent,
      mentions_received: ch.mentions_received,
      reactions_given: ch.reactions_given,
      reactions_received: ch.reactions_received,
      thread_participations: ch.thread_participations,
      files_shared: ch.files_shared,
      // 活動割合: このチャンネルのメッセージ数 / 全メッセージ数（小数点1桁まで）
      activity_percentage: totalMessages > 0
        ? Math.round((ch.messages_sent / totalMessages) * 1000) / 10
        : 0,
    }))
    .sort((a, b) => b.messages_sent - a.messages_sent); // メッセージ数降順

  // 全チャンネルのメッセージ詳細を日時昇順でソート
  const messages = completedStats
    .flatMap((ch) => ch.message_details) // 全チャンネルのメッセージを1つの配列に展開
    .sort((a, b) => a.datetime.localeCompare(b.datetime)); // 日時昇順

  // レポートオブジェクトを構築
  const report = {
    meta: {
      app_version: "1.0.0", // アプリのバージョン
      generated_at: new Date().toISOString(), // レポート生成日時
      user_id: meta.user_id,
      user_name: meta.user_name,
      workspace_id: meta.workspace_id,
      period_from: meta.period_from,
      period_to: meta.period_to,
      watched_channels_count: completedStats.length, // 監視チャンネル数
    },
    summary: {
      total_messages_sent: totalMessages,
      total_mentions_received: totalMentions,
      total_reactions_given: totalReactionsGiven,
      total_reactions_received: totalReactionsReceived,
      total_thread_participations: totalThreads,
      total_files_shared: totalFiles,
      channels_active: channelsActive, // メッセージ送信のあったチャンネル数
    },
    channels,
    messages,
  };

  // 整形された JSON 文字列として返す（インデント2スペース）
  return JSON.stringify(report, null, 2);
}

/**
 * レポートのファイル名を生成する
 * 形式: mystats_{userId}_{from}_{to}.json
 * 例: mystats_U12345_20240101_20240107.json
 */
export function buildFileName(
  userId: string,
  periodFrom: string,
  periodTo: string,
): string {
  const from = periodFrom.replace(/-/g, ""); // ハイフンを除去（20240101 形式）
  const to = periodTo.replace(/-/g, "");
  return `mystats_${userId}_${from}_${to}.json`;
}
