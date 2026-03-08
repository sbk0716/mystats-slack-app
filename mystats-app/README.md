# MyStats — mystats-app

書籍「Slack Platform実践入門」の第 5〜11 章で開発するメインアプリです。
Slack の活動データを収集し、JSON レポートとしてエクスポートする「振り返り Bot」を実装します。

## プロジェクト構成

```
mystats-app/
├── functions/
│   ├── manage_channels.ts        # チャンネル登録・解除・一覧（ManageChannelsFunction）
│   ├── start_collection.ts       # データ収集ジョブの開始（StartCollectionFunction）
│   ├── process_job_step.ts       # ジョブの 1 ステップを処理（ProcessJobStepFunction）
│   ├── export_data.ts            # JSON レポート生成・ファイルアップロード（ExportDataFunction）
│   └── *_test.ts                 # 各 Function のユニットテスト
├── workflows/
│   ├── channel_manage_workflow.ts  # チャンネル管理ワークフロー
│   ├── collect_workflow.ts         # データ収集ワークフロー
│   └── job_processor_workflow.ts   # ジョブ処理ワークフロー
├── triggers/
│   ├── channel_manage_trigger.ts       # チャンネル管理用 Link Trigger
│   ├── collect_trigger.ts              # データ収集用 Link Trigger
│   ├── job_processor_trigger.ts        # ジョブ処理用 Event Trigger
│   └── job_processor_manual_trigger.ts # ジョブ処理用 Link Trigger（手動実行）
├── datastores/
│   ├── watched_channels.ts       # 監視チャンネル Datastore
│   └── collection_jobs.ts        # 収集ジョブ Datastore
├── utils/
│   ├── message_formatter.ts      # メッセージフォーマット
│   ├── period_resolver.ts        # 期間計算
│   ├── stats_aggregator.ts       # 統計集計
│   ├── stats_helpers.ts          # 統計ヘルパー
│   ├── json_builder.ts           # JSON レポート組み立て
│   ├── file_uploader.ts          # ファイルアップロード
│   └── *_test.ts                 # 各ユーティリティのユニットテスト
├── types/
│   ├── index.ts                  # 共通型定義
│   ├── job.ts                    # ジョブ関連型
│   └── errors.ts                 # エラー型
├── test_utils/
│   ├── fixtures.ts               # テスト用フィクスチャ
│   └── mock_fetch.ts             # fetch モック
├── .devcontainer/                # Dev Containers 設定（任意・slack create が自動生成）
├── .slack/                       # Slack CLI 設定（自動管理）
├── .vscode/                      # VS Code Deno 拡張設定
├── assets/                       # アプリアイコン等
├── manifest.ts                   # アプリ定義
└── deno.jsonc                    # Deno 設定
```

## セットアップ

[Slack CLI](https://api.slack.com/automation/quickstart) と [Deno](https://deno.land/) がインストール済みであること。

## ローカル実行

```bash
slack run
```

初回起動時に Trigger 作成を促されるので、使用する Trigger 定義ファイルを選択します。

## テスト

```bash
deno test
```

## デプロイ

```bash
slack deploy
```
