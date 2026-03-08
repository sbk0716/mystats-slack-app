// ──────────────────────────────────────────────
// アプリマニフェスト
// Slack プラットフォームにアプリの構成情報を宣言する
// ワークフロー、データストア、Bot スコープをここで一括管理
// ──────────────────────────────────────────────
import { Manifest } from "deno-slack-sdk/mod.ts";
import WatchedChannelsDatastore from "./datastores/watched_channels.ts";
import CollectionJobsDatastore from "./datastores/collection_jobs.ts";
import ChannelManageWorkflow from "./workflows/channel_manage_workflow.ts";
import CollectWorkflow from "./workflows/collect_workflow.ts";
import JobProcessorWorkflow from "./workflows/job_processor_workflow.ts";

export default Manifest({
  name: "MyStats", // Slack に表示されるアプリ名
  description: "Slack 振り返り Bot", // アプリの説明
  icon: "assets/default_new_app_icon.png", // アプリアイコン画像

  // アプリに含まれるワークフロー（3つ）
  workflows: [ChannelManageWorkflow, CollectWorkflow, JobProcessorWorkflow],

  outgoingDomains: [], // 外部ドメインへのリクエストなし（Slack API のみ使用）

  // アプリが使用するデータストア（2つ）
  datastores: [
    WatchedChannelsDatastore, // ユーザーの監視チャンネル管理
    CollectionJobsDatastore, // データ収集ジョブの状態管理
  ],

  // Bot に必要な OAuth スコープ
  botScopes: [
    "commands", // スラッシュコマンド・ショートカット
    "chat:write", // DM や通常チャンネルへのメッセージ送信
    "chat:write.public", // 未参加のパブリックチャンネルへの投稿
    "channels:history", // パブリックチャンネルのメッセージ履歴取得
    "channels:read", // パブリックチャンネルの情報取得
    "groups:history", // プライベートチャンネルのメッセージ履歴取得
    "groups:read", // プライベートチャンネルの情報取得
    "datastore:read", // データストアの読み取り
    "datastore:write", // データストアの書き込み
    "files:write", // ファイルアップロード（JSON レポート出力用）
    "users:read", // ユーザー情報の取得（レポートのメタデータ用）
  ],
});
