# ディレクトリ構成

## 全体構成

```
mystats-app/
├── manifest.ts              -- アプリのマニフェスト（名前・スコープ・構成要素の宣言）
├── deno.jsonc               -- Deno 設定ファイル（依存関係・タスク・リント設定）
├── datastores/              -- Datastore 定義
│   ├── watched_channels.ts  -- 監視チャンネルテーブル
│   └── collection_jobs.ts   -- 収集ジョブテーブル
├── types/                   -- 型定義
│   ├── index.ts             -- 型の re-export エントリーポイント
│   ├── job.ts               -- JobStatus 定数 / CollectionJob インターフェース
│   └── errors.ts            -- SlackErrorCode 定数
├── triggers/                -- トリガー定義
│   ├── channel_manage_trigger.ts      -- チャンネル管理（Link Trigger）
│   ├── collect_trigger.ts              -- データ収集（Link Trigger）
│   ├── job_processor_trigger.ts        -- ジョブ処理（Scheduled Trigger / 平日）
│   └── job_processor_manual_trigger.ts -- ジョブ処理（手動 / E2E テスト用）
├── workflows/               -- ワークフロー定義
│   ├── channel_manage_workflow.ts  -- チャンネル管理（3ステップ）
│   ├── collect_workflow.ts         -- データ収集開始（3ステップ）
│   └── job_processor_workflow.ts   -- ジョブ処理（1ステップ）
├── functions/               -- カスタム関数（ビジネスロジック）
│   ├── manage_channels.ts          -- チャンネルの追加・削除・一覧
│   ├── start_collection.ts         -- 収集ジョブの初期化
│   ├── process_job_step.ts         -- ジョブの段階的処理（メイン処理）
│   ├── export_data.ts              -- データエクスポート（単独実行用）
│   └── *_test.ts                   -- 各関数のテスト
├── utils/                   -- ユーティリティ関数
│   ├── message_formatter.ts        -- メッセージ文字列のフォーマット
│   ├── period_resolver.ts          -- 期間タイプ → 日付変換
│   ├── stats_aggregator.ts         -- メッセージからの統計抽出
│   ├── json_builder.ts             -- JSON レポート構築
│   ├── file_uploader.ts            -- Slack ファイルアップロード
│   ├── stats_helpers.ts            -- 統計の合計計算
│   └── *_test.ts                   -- 各ユーティリティのテスト
├── test_utils/              -- テスト用ユーティリティ
│   ├── fixtures.ts                 -- モックデータ生成
│   └── mock_fetch.ts               -- fetch スタブ
├── assets/                  -- 静的ファイル
│   └── default_new_app_icon.png    -- アプリアイコン
└── docs/                    -- 設計書（このディレクトリ）
```

## ファイル数

| カテゴリ | 実装ファイル | テストファイル |
|---|---|---|
| Functions | 4 | 4 |
| Utils | 6 | 5 |
| Workflows | 3 | - |
| Triggers | 4 | - |
| Datastores | 2 | - |
| Types | 3 | - |
| Test Utils | 2 | - |
| 設定 | 2 | - |
| **合計** | **26** | **9** |
