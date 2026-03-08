// workflows/greeting_workflow.ts
import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { GreetingFunction } from "../functions/greeting.ts";

export const GreetingWorkflow = DefineWorkflow({
  callback_id: "greeting_workflow",
  title: "Greeting Workflow",
  description: "ユーザーに挨拶するワークフロー",
  input_parameters: {
    properties: {
      interactivity: {
        type: Schema.slack.types.interactivity,
      },
      channel_id: {
        type: Schema.slack.types.channel_id,
      },
      user_id: {
        type: Schema.slack.types.user_id,
      },
    },
    required: ["interactivity", "user_id"],
  },
});

// Step 1: Run greeting function
const greetingStep = GreetingWorkflow.addStep(GreetingFunction, {
  user_id: GreetingWorkflow.inputs.user_id,
});

// Step 2: Send message
GreetingWorkflow.addStep(Schema.slack.functions.SendMessage, {
  channel_id: GreetingWorkflow.inputs.channel_id,
  message: greetingStep.outputs.greeting,
});
