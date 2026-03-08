# Datastore 設計

## テーブル一覧

### watched_channels（監視チャンネル）

ユーザーが統計収集対象として登録したチャンネルを管理するテーブルです。

| 属性名 | 型 | 説明 |
|---|---|---|
| `id` (PK) | string | 複合主キー: `{user_id}_{channel_id}` |
| `user_id` | string | 登録したユーザーの Slack ID |
| `channel_id` | string | 監視対象チャンネルの Slack ID |
| `channel_name` | string | チャンネル名（表示用） |
| `added_at` | string | 登録日（YYYY-MM-DD） |

### collection_jobs（収集ジョブ）

データ収集ジョブの状態を管理するテーブルです。非同期ジョブキューとして機能します。

| 属性名 | 型 | 説明 |
|---|---|---|
| `job_id` (PK) | string | ジョブ ID: `{user_id}_{timestamp}` |
| `user_id` | string | 依頼ユーザーの Slack ID |
| `status` | string | ジョブステータス |
| `period_from` | string | 収集期間の開始日 |
| `period_to` | string | 収集期間の終了日 |
| `channel_ids` | string | 対象チャンネル ID の JSON 配列 |
| `current_channel_index` | number | 処理中チャンネルのインデックス |
| `current_cursor` | string | ページネーション用カーソル |
| `partial_stats` | string | 処理中チャンネルの途中経過（JSON） |
| `completed_stats` | string | 完了チャンネルの統計配列（JSON） |
| `progress_ts` | string | 進捗メッセージの ts |
| `created_at` | string | 作成日時（ISO 8601） |
| `updated_at` | string | 更新日時（ISO 8601） |
| `error_message` | string | エラーメッセージ（失敗時） |

## ジョブステータス遷移

以下の状態遷移図は、collection_jobs テーブルの `status` フィールドがどのように変化するかを示しています。ジョブは PENDING → COLLECTING → COMPLETED と正常遷移するか、タイムアウトや API エラーで FAILED に遷移します。

```mermaid
stateDiagram-v2
    [*] --> PENDING: ジョブ作成
    PENDING --> COLLECTING: ProcessJobStep が処理開始
    COLLECTING --> COMPLETED: 全チャンネル処理完了
    PENDING --> FAILED: 24時間タイムアウト
    COLLECTING --> FAILED: API エラー / タイムアウト
```

| ステータス | 説明 |
|---|---|
| `pending` | 作成直後。まだ処理が始まっていない |
| `collecting` | メッセージ収集中 |
| `completed` | 全チャンネルの収集完了、レポート出力済み |
| `failed` | タイムアウトまたはエラーで失敗 |
