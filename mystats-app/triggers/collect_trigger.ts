// ──────────────────────────────────────────────
// データ収集トリガー（Link Trigger / ショートカット）
// ユーザーがリンクをクリックすると collect_workflow が起動し、
// 期間選択フォームが表示される
// ──────────────────────────────────────────────
import { Trigger } from "deno-slack-sdk/types.ts";
import { TriggerContextData, TriggerTypes } from "deno-slack-api/mod.ts";
import CollectWorkflow from "../workflows/collect_workflow.ts";

const trigger: Trigger<typeof CollectWorkflow.definition> = {
  type: TriggerTypes.Shortcut, // ショートカット型（ユーザーがリンクをクリックして起動）
  name: "データ収集", // Slack UI に表示されるトリガー名
  description: "Slack 活動データを収集してエクスポート",
  workflow: `#/workflows/${CollectWorkflow.definition.callback_id}`, // 起動するワークフローへの参照
  inputs: {
    interactivity: { value: TriggerContextData.Shortcut.interactivity }, // フォーム表示に必要
    user_id: { value: TriggerContextData.Shortcut.user_id }, // 実行ユーザーの ID
  },
};

export default trigger;
