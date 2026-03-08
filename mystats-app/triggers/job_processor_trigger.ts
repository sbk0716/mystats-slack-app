// ──────────────────────────────────────────────
// ジョブ処理トリガー（Scheduled Trigger / 定期実行）
// 平日のみ定期的に job_processor_workflow を起動し、
// 未処理のジョブを1ステップずつ処理する
// ──────────────────────────────────────────────
import { Trigger } from "deno-slack-sdk/types.ts";
import { TriggerTypes } from "deno-slack-api/mod.ts";
import JobProcessorWorkflow from "../workflows/job_processor_workflow.ts";

const trigger: Trigger<typeof JobProcessorWorkflow.definition> = {
  type: TriggerTypes.Scheduled, // スケジュール型（Slack プラットフォームが自動で起動）
  name: "MyStats ジョブ処理",
  workflow: `#/workflows/${JobProcessorWorkflow.definition.callback_id}`, // 起動するワークフロー
  inputs: {}, // ジョブ処理は入力パラメータ不要（Datastore から自動取得）
  schedule: {
    start_time: "2026-03-09T08:00:00+09:00", // スケジュール開始日時（JST 08:00）
    frequency: {
      type: "weekly", // 毎週実行
      on_days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], // 平日のみ
      repeats_every: 1, // 毎週（1週間ごと）
    },
  },
};

export default trigger;
