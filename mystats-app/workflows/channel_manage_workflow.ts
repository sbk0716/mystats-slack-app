// ──────────────────────────────────────────────
// チャンネル管理ワークフロー
// ユーザーがウォッチチャンネルを追加・削除・一覧表示するための3ステップワークフロー
// 起動方法: channel_manage_trigger（ショートカットリンク）
// ──────────────────────────────────────────────
import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { ManageChannelsFunction } from "../functions/manage_channels.ts";

// ワークフロー定義
// callback_id はトリガーやマニフェストから参照される一意な識別子
const ChannelManageWorkflow = DefineWorkflow({
  callback_id: "channel_manage_workflow",
  title: "ウォッチチャンネルの管理",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity }, // フォーム表示に必要なインタラクティビティトークン
      user_id: { type: Schema.slack.types.user_id }, // 操作を実行するユーザーの ID
    },
    required: ["interactivity", "user_id"], // どちらも必須
  },
});

// ──────────────────────────────────────────────
// Step 1: チャンネル管理フォームを表示
// ユーザーに「追加 / 削除 / 一覧」の操作と対象チャンネルを選択してもらう
// ──────────────────────────────────────────────
const formStep = ChannelManageWorkflow.addStep(
  Schema.slack.functions.OpenForm, // Slack 組み込みの OpenForm 関数
  {
    title: "ウォッチチャンネルの管理",
    interactivity: ChannelManageWorkflow.inputs.interactivity,
    submit_label: "実行",
    fields: {
      elements: [
        {
          name: "operation", // 操作種別
          title: "操作を選んでください",
          type: Schema.types.string,
          enum: ["add", "remove", "list"], // 選択肢のバリュー
          choices: [
            { value: "add", title: "チャンネルを追加する" },
            { value: "remove", title: "チャンネルを削除する" },
            { value: "list", title: "登録一覧を表示する" },
          ],
        },
        {
          name: "target_channel_id", // 対象チャンネル（追加・削除時のみ使用）
          title: "対象チャンネル（追加/削除時のみ）",
          type: Schema.slack.types.channel_id, // Slack のチャンネル選択 UI を表示
          description: "一覧表示の場合は選択不要です",
        },
      ],
      required: ["operation"], // 操作は必須、チャンネルは任意（一覧表示時は不要）
    },
  },
);

// ──────────────────────────────────────────────
// Step 2: カスタム関数で操作を実行
// フォームの入力値を ManageChannelsFunction に渡す
// ──────────────────────────────────────────────
const resultStep = ChannelManageWorkflow.addStep(ManageChannelsFunction, {
  user_id: ChannelManageWorkflow.inputs.user_id, // 操作を実行するユーザー
  operation: formStep.outputs.fields.operation, // フォームで選択された操作
  target_channel_id: formStep.outputs.fields.target_channel_id, // 対象チャンネル
});

// ──────────────────────────────────────────────
// Step 3: 結果メッセージをユーザーの DM に送信
// ManageChannelsFunction の出力メッセージをそのまま送る
// ──────────────────────────────────────────────
ChannelManageWorkflow.addStep(Schema.slack.functions.SendDm, {
  user_id: ChannelManageWorkflow.inputs.user_id,
  message: resultStep.outputs.message, // 関数が返した結果メッセージ
});

export default ChannelManageWorkflow;
