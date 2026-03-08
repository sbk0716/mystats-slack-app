// functions/greeting.ts
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";

export const GreetingFunction = DefineFunction({
  callback_id: "greeting_function",
  title: "Greeting",
  description: "挨拶メッセージを生成する",
  source_file: "functions/greeting.ts",
  input_parameters: {
    properties: {
      user_id: {
        type: Schema.slack.types.user_id,
        description: "挨拶する相手",
      },
    },
    required: ["user_id"],
  },
  output_parameters: {
    properties: {
      greeting: {
        type: Schema.types.string,
        description: "挨拶メッセージ",
      },
    },
    required: ["greeting"],
  },
});

export default SlackFunction(
  GreetingFunction,
  ({ inputs }) => {
    const greeting = `こんにちは <@${inputs.user_id}> さん！MyStats へようこそ`;
    return { outputs: { greeting } };
  },
);
