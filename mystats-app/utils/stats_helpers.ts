// ──────────────────────────────────────────────
// 統計ヘルパー
// 複数チャンネルの統計データを集計して合計値を計算する
// message_formatter.ts と json_builder.ts から使用される共通ユーティリティ
// ──────────────────────────────────────────────
import type { ChannelStats } from "./stats_aggregator.ts";

// 全チャンネルの合計統計を表すインターフェース
export interface StatsTotals {
  totalMessages: number; // 全チャンネルの送信メッセージ合計
  totalMentions: number; // 全チャンネルのメンション受信合計
  totalReactionsGiven: number; // 全チャンネルのリアクション付与合計
  totalReactionsReceived: number; // 全チャンネルのリアクション受信合計
  totalThreads: number; // 全チャンネルのスレッド参加合計
  totalFiles: number; // 全チャンネルのファイル共有合計
  channelsActive: number; // メッセージ送信が1件以上あったチャンネル数
}

/**
 * チャンネルごとの統計配列から、全体の合計値を計算する
 * reduce で各項目を合計し、active チャンネル数もカウント
 */
export function calculateTotals(stats: ChannelStats[]): StatsTotals {
  return {
    totalMessages: stats.reduce((s, ch) => s + ch.messages_sent, 0),
    totalMentions: stats.reduce((s, ch) => s + ch.mentions_received, 0),
    totalReactionsGiven: stats.reduce((s, ch) => s + ch.reactions_given, 0),
    totalReactionsReceived: stats.reduce(
      (s, ch) => s + ch.reactions_received,
      0,
    ),
    totalThreads: stats.reduce((s, ch) => s + ch.thread_participations, 0),
    totalFiles: stats.reduce((s, ch) => s + ch.files_shared, 0),
    // メッセージ送信が1件以上あったチャンネルを「アクティブ」とカウント
    channelsActive: stats.filter((ch) => ch.messages_sent > 0).length,
  };
}
