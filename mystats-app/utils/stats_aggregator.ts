// ──────────────────────────────────────────────
// 統計集計モジュール
// Slack メッセージの配列から、ユーザーの活動統計を抽出・蓄積する
// process_job_step.ts のメッセージ処理ループで呼び出される
// ──────────────────────────────────────────────

// ── 型定義 ──

// Slack API の conversations.history が返すメッセージオブジェクトの型
export interface SlackMessage {
  user?: string; // メッセージの送信者ユーザー ID
  subtype?: string; // メッセージのサブタイプ（channel_join, bot_message など）。通常メッセージは undefined
  ts: string; // メッセージのタイムスタンプ（一意識別子としても機能）
  text?: string; // メッセージ本文
  thread_ts?: string; // スレッドの親メッセージの ts（スレッド内メッセージの場合に存在）
  reply_users?: string[]; // スレッドに返信したユーザー ID のリスト（親メッセージにのみ存在）
  files?: unknown[]; // 添付ファイルの配列
  reactions?: { users?: string[]; count?: number }[]; // リアクションの配列
}

// メッセージの詳細情報（レポートの messages セクション用）
export interface MessageDetail {
  ts: string; // メッセージのタイムスタンプ
  channel_id: string; // チャンネル ID
  channel_name: string; // チャンネル名
  text_preview: string; // メッセージ本文の先頭100文字
  is_thread_reply: boolean; // スレッド返信かどうか
  has_file: boolean; // ファイルが添付されているかどうか
  datetime: string; // ISO 8601 形式の日時文字列
}

// チャンネルごとの統計情報
export interface ChannelStats {
  channel_id: string; // チャンネル ID
  channel_name: string; // チャンネル名
  messages_sent: number; // ユーザーが送信したメッセージ数
  mentions_received: number; // ユーザーへのメンション数
  reactions_given: number; // ユーザーが付けたリアクション数
  reactions_received: number; // ユーザーのメッセージに付けられたリアクション数
  thread_participations: number; // ユーザーが参加しているスレッド数
  files_shared: number; // ユーザーが共有したファイル数
  message_details: MessageDetail[]; // メッセージの詳細情報リスト
}

/**
 * 空のチャンネル統計オブジェクトを生成する
 * 全カウンターが0で、メッセージ詳細は空配列
 */
export function emptyChannelStats(
  channelId: string,
  channelName: string,
): ChannelStats {
  return {
    channel_id: channelId,
    channel_name: channelName,
    messages_sent: 0,
    mentions_received: 0,
    reactions_given: 0,
    reactions_received: 0,
    thread_participations: 0,
    files_shared: 0,
    message_details: [],
  };
}

/**
 * メッセージの配列から統計情報を抽出し、既存の stats オブジェクトに蓄積する
 * ページネーションで複数回呼ばれるため、stats は累積的に更新される（破壊的操作）
 *
 * @param messages Slack API から取得したメッセージの配列
 * @param userId 統計を取りたいユーザーの Slack ID
 * @param stats 蓄積先の統計オブジェクト（この関数で直接変更される）
 */
export function extractStatsFromMessages(
  messages: SlackMessage[],
  userId: string,
  stats: ChannelStats,
): void {
  for (const msg of messages) {
    // ── ユーザー自身のメッセージをカウント ──
    // subtype が undefined = 通常のユーザーメッセージ（bot や system メッセージを除外）
    if (msg.user === userId && msg.subtype === undefined) {
      stats.messages_sent++;
      // メッセージの詳細情報を記録（レポートの messages セクション用）
      stats.message_details.push({
        ts: msg.ts,
        channel_id: stats.channel_id,
        channel_name: stats.channel_name,
        text_preview: msg.text?.substring(0, 100) ?? "", // 先頭100文字のプレビュー
        is_thread_reply: !!msg.thread_ts && msg.thread_ts !== msg.ts, // thread_ts があり、自分自身の ts と異なれば返信
        has_file: (msg.files?.length ?? 0) > 0,
        datetime: new Date(parseFloat(msg.ts) * 1000).toISOString(), // ts（秒）を ISO 日時に変換
      });
    }

    // ── メンション受信のカウント ──
    // メッセージ本文に <@USER_ID> 形式のメンションが含まれているかチェック
    if (msg.text?.includes(`<@${userId}>`)) {
      stats.mentions_received++;
    }

    // ── リアクションのカウント ──
    if (msg.reactions) {
      for (const reaction of msg.reactions) {
        // ユーザーが付けたリアクション（reaction.users に自分が含まれている）
        if (reaction.users?.includes(userId)) {
          stats.reactions_given++;
        }
        // ユーザーのメッセージに付けられたリアクション（自分のメッセージへの全リアクション）
        if (msg.user === userId) {
          stats.reactions_received += reaction.count ?? 0;
        }
      }
    }

    // ── スレッド参加のカウント ──
    // 親メッセージの reply_users にユーザーが含まれている場合
    if (msg.thread_ts && msg.reply_users?.includes(userId)) {
      stats.thread_participations++;
    }

    // ── ファイル共有のカウント ──
    // ユーザー自身のメッセージに添付されたファイル数
    if (msg.user === userId && msg.files?.length) {
      stats.files_shared += msg.files.length;
    }
  }
}
