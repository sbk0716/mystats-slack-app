# Trigger 構成

## トリガー一覧

| トリガー | タイプ | 起動するワークフロー | 用途 |
|---|---|---|---|
| `channel_manage_trigger` | Shortcut (Link) | `channel_manage_workflow` | チャンネル管理フォームを表示 |
| `collect_trigger` | Shortcut (Link) | `collect_workflow` | データ収集設定フォームを表示 |
| `job_processor_trigger` | Scheduled | `job_processor_workflow` | 平日定期実行でジョブを処理 |
| `job_processor_manual_trigger` | Shortcut (Link) | `job_processor_workflow` | E2E テスト用の手動実行 |

## Link Trigger（ショートカット）

Link Trigger はユーザーがリンクをクリックして起動するトリガーです。Slack のブックマークバーやメッセージにリンクとして貼り付けて使います。

**入力パラメータ**:
- `interactivity`: フォーム表示に必要なインタラクティビティトークン
- `user_id`: トリガーを実行したユーザーの ID

## Scheduled Trigger（定期実行）

Scheduled Trigger は Slack Platform が自動で起動するトリガーです。

**スケジュール設定**:
- 開始日時: `2026-03-09T08:00:00+09:00`（JST 08:00）
- 頻度: 毎週
- 実行曜日: 月〜金（平日のみ）
- 入力パラメータ: なし（処理対象は Datastore から自動取得）

## 手動トリガー（E2E テスト用）

`job_processor_manual_trigger` は開発・テスト時にスケジュールを待たずジョブ処理を手動実行するためのトリガーです。本番では使用しません。
