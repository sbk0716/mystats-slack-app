// manifest.ts
import { Manifest } from "deno-slack-sdk/mod.ts";
import { GreetingWorkflow } from "./workflows/greeting_workflow.ts";

export default Manifest({
  name: "MyStats",
  description: "あなたの Slack 活動データを収集し、JSON でエクスポートします",
  icon: "assets/icon.png",
  workflows: [GreetingWorkflow],
  outgoingDomains: [],
  botScopes: [
    "chat:write",
    "chat:write.public",
  ],
});
