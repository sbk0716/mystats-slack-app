// ──────────────────────────────────────────────
// ジョブ処理ワークフロー
// Scheduled Trigger（平日定期実行）または手動トリガーで起動される
// 1回の実行で1ステップ分（1チャンネル分）のデータ収集を処理する
// 全チャンネルの処理が完了するまで、スケジュールに従って繰り返し起動される
// ──────────────────────────────────────────────
import { DefineWorkflow } from "deno-slack-sdk/mod.ts";
import { ProcessJobStepFunction } from "../functions/process_job_step.ts";

const JobProcessorWorkflow = DefineWorkflow({
  callback_id: "job_processor_workflow",
  title: "ジョブ処理（毎時）",
  input_parameters: {
    properties: {}, // 入力パラメータなし（処理対象は Datastore から自動取得）
    required: [],
  },
});

// ──────────────────────────────────────────────
// Step 1: ジョブを1ステップ分処理する
// Datastore から PENDING/COLLECTING のジョブを取得し、
// 次のチャンネルのメッセージ履歴を収集する
// ──────────────────────────────────────────────
JobProcessorWorkflow.addStep(ProcessJobStepFunction, {});

export default JobProcessorWorkflow;
