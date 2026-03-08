// ──────────────────────────────────────────────
// ジョブ処理トリガー（手動 / E2E テスト用）
// 開発・テスト時にスケジュールを待たずジョブ処理を手動実行できる
// 本番では scheduled trigger（job_processor_trigger.ts）を使用する
// ──────────────────────────────────────────────
import { Trigger } from "deno-slack-sdk/types.ts";
import { TriggerTypes } from "deno-slack-api/mod.ts";
import JobProcessorWorkflow from "../workflows/job_processor_workflow.ts";

/**
 * E2E テスト用：手動でジョブ処理を実行するショートカットトリガー
 * 本番では scheduled trigger (hourly) を使用
 */
const trigger: Trigger<typeof JobProcessorWorkflow.definition> = {
  type: TriggerTypes.Shortcut, // ショートカット型（手動でリンクをクリックして起動）
  name: "ジョブ処理（手動）",
  description: "テスト用：手動でジョブ処理ステップを実行",
  workflow: `#/workflows/${JobProcessorWorkflow.definition.callback_id}`,
  inputs: {}, // ジョブ処理は入力パラメータ不要
};

export default trigger;
