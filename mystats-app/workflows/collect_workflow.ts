// ──────────────────────────────────────────────
// データ収集ワークフロー
// ユーザーが収集期間を選択し、データ収集ジョブを作成する3ステップワークフロー
// 起動方法: collect_trigger（ショートカットリンク）
// ──────────────────────────────────────────────
import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { StartCollectionFunction } from "../functions/start_collection.ts";

const CollectWorkflow = DefineWorkflow({
  callback_id: "collect_workflow",
  title: "データ収集",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity }, // フォーム表示に必要
      user_id: { type: Schema.slack.types.user_id }, // 収集を依頼するユーザー
    },
    required: ["interactivity", "user_id"],
  },
});

// ──────────────────────────────────────────────
// Step 1: 収集設定フォームを表示
// 期間の選択（今日 / 今週 / カスタム）と、カスタム期間の日付入力
// ──────────────────────────────────────────────
const formStep = CollectWorkflow.addStep(
  Schema.slack.functions.OpenForm,
  {
    title: "データ収集設定",
    interactivity: CollectWorkflow.inputs.interactivity,
    submit_label: "収集開始",
    fields: {
      elements: [
        {
          name: "period", // 収集期間の種類
          title: "収集期間",
          type: Schema.types.string,
          enum: ["today", "this_week", "custom"],
          choices: [
            { value: "today", title: "今日" },
            { value: "this_week", title: "今週（月〜日）" },
            { value: "custom", title: "カスタム期間" },
          ],
        },
        {
          name: "date_from", // カスタム期間の開始日
          title: "開始日（カスタムの場合）",
          type: Schema.slack.types.date, // Slack のカレンダー UI を表示
          description: "カスタム期間の場合のみ指定してください",
        },
        {
          name: "date_to", // カスタム期間の終了日
          title: "終了日（カスタムの場合）",
          type: Schema.slack.types.date,
          description: "カスタム期間の場合のみ指定してください",
        },
      ],
      required: ["period"], // 期間選択は必須。カスタム日付は任意（custom 選択時のみ使用）
    },
  },
);

// ──────────────────────────────────────────────
// Step 2: 収集ジョブを作成
// StartCollectionFunction がジョブレコードを Datastore に保存し、進捗メッセージを送信する
// ──────────────────────────────────────────────
const resultStep = CollectWorkflow.addStep(StartCollectionFunction, {
  user_id: CollectWorkflow.inputs.user_id,
  period: formStep.outputs.fields.period, // 選択された期間タイプ
  date_from: formStep.outputs.fields.date_from, // カスタム開始日（未指定なら undefined）
  date_to: formStep.outputs.fields.date_to, // カスタム終了日（未指定なら undefined）
});

// ──────────────────────────────────────────────
// Step 3: 結果メッセージを DM に送信
// ──────────────────────────────────────────────
CollectWorkflow.addStep(Schema.slack.functions.SendDm, {
  user_id: CollectWorkflow.inputs.user_id,
  message: resultStep.outputs.message,
});

export default CollectWorkflow;
