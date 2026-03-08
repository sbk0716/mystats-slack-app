// ──────────────────────────────────────────────
// 監視チャンネル Datastore 定義
// ユーザーが「このチャンネルの統計を取りたい」と登録したチャンネルを保存する
// 1ユーザーにつき最大10チャンネルまで登録可能
// ──────────────────────────────────────────────
import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

// DefineDatastore で Slack プラットフォームのデータストアを定義する
// 内部的には DynamoDB テーブルとして作成される
const WatchedChannelsDatastore = DefineDatastore({
  name: "watched_channels", // テーブル名（manifest.ts で参照される）
  primary_key: "id", // プライマリキー属性名
  attributes: {
    id: {
      type: Schema.types.string,
      description: "複合主キー: {user_id}_{channel_id}", // ユーザーとチャンネルの組み合わせで一意にする
    },
    user_id: {
      type: Schema.types.string, // 登録したユーザーの Slack ID
    },
    channel_id: {
      type: Schema.types.string, // 監視対象チャンネルの Slack ID
    },
    channel_name: {
      type: Schema.types.string, // チャンネル名（表示用。登録時に取得して保存する）
    },
    added_at: {
      type: Schema.types.string, // 登録日時（ISO 8601 形式）
    },
  },
});

export default WatchedChannelsDatastore;
