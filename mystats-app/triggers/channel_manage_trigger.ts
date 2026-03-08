// ──────────────────────────────────────────────
// チャンネル管理トリガー（Link Trigger / ショートカット）
// Slack のブックマークバーやメッセージにリンクとして貼り付けて使う
// クリックすると channel_manage_workflow が起動する
// ──────────────────────────────────────────────
import { Trigger } from "deno-slack-sdk/types.ts";
import { TriggerContextData, TriggerTypes } from "deno-slack-api/mod.ts";
import ChannelManageWorkflow from "../workflows/channel_manage_workflow.ts";

// Trigger の型パラメータにワークフロー定義を渡すことで、inputs の型チェックが効く
const trigger: Trigger<typeof ChannelManageWorkflow.definition> = {
  type: TriggerTypes.Shortcut, // ショートカット型（ユーザーがリンクをクリックして起動）
  name: "チャンネル管理", // Slack UI に表示されるトリガー名
  description: "ウォッチチャンネルの追加・削除・一覧表示",
  workflow: `#/workflows/${ChannelManageWorkflow.definition.callback_id}`, // 起動するワークフローへの参照
  inputs: {
    // TriggerContextData.Shortcut からコンテキスト値を渡す
    interactivity: { value: TriggerContextData.Shortcut.interactivity }, // フォーム表示に必要なインタラクティビティトークン
    user_id: { value: TriggerContextData.Shortcut.user_id }, // トリガーを実行したユーザーの ID
  },
};

export default trigger;
