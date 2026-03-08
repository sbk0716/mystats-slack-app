# MyStats — hello-app

書籍「Slack Platform実践入門」の第 3〜4 章で使用するサンプルアプリです。
Slack Platform（Deno SDK）の **Custom Function → Workflow → Trigger** の 3 層パターンを体験できます。

## プロジェクト構成

```
hello-app/
├── functions/
│   └── greeting.ts          # GreetingFunction（挨拶メッセージ生成）
├── workflows/
│   └── greeting_workflow.ts  # GreetingWorkflow（2 ステップ）
├── triggers/
│   └── greeting_trigger.ts   # Link Trigger（Shortcut）
├── .devcontainer/             # Dev Containers 設定（任意・slack create が自動生成）
├── .slack/                    # Slack CLI 設定（自動管理）
├── .vscode/                   # VS Code Deno 拡張設定
├── assets/                    # アプリアイコン等
├── manifest.ts                # アプリ定義
└── deno.jsonc                 # Deno 設定
```

## セットアップ

[Slack CLI](https://api.slack.com/automation/quickstart) がインストール済みであること。

## ローカル実行

```bash
slack run
```

初回起動時に Trigger 作成を促されるので `triggers/greeting_trigger.ts` を選択します。
生成された Link Trigger URL をチャンネルに貼り付けて「**Start Workflow**」をクリックすると、挨拶メッセージが投稿されます。

## デプロイ

```bash
slack deploy
```
