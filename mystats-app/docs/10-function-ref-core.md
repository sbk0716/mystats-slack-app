# 主要 Function リファレンス

## ManageChannelsFunction

**ファイル**: `functions/manage_channels.ts`
**callback_id**: `manage_channels_function`

ウォッチチャンネルの追加・削除・一覧表示を行う。

### 入力

| パラメータ | 型 | 必須 | 説明 |
|---|---|---|---|
| `user_id` | user_id | はい | 操作を実行するユーザー |
| `operation` | string | はい | `"add"` / `"remove"` / `"list"` |
| `target_channel_id` | channel_id | いいえ | 対象チャンネル（add/remove 時のみ） |

### 出力

| パラメータ | 型 | 説明 |
|---|---|---|
| `message` | string | 操作結果のメッセージ |

### 処理内容

- **add**: チャンネル数上限（10件）チェック → 重複チェック → チャンネル情報取得 → Datastore に保存
- **remove**: 複合主キー（`{user_id}_{channel_id}`）で Datastore から削除
- **list**: ユーザーの全登録チャンネルを取得してフォーマット

---

## StartCollectionFunction

**ファイル**: `functions/start_collection.ts`
**callback_id**: `start_collection_function`

データ収集ジョブを初期化する。

### 入力

| パラメータ | 型 | 必須 | 説明 |
|---|---|---|---|
| `user_id` | user_id | はい | 収集を依頼するユーザー |
| `period` | string | はい | `"today"` / `"this_week"` / `"custom"` |
| `date_from` | string | いいえ | カスタム期間の開始日 |
| `date_to` | string | いいえ | カスタム期間の終了日 |

### 出力

| パラメータ | 型 | 説明 |
|---|---|---|
| `success` | boolean | ジョブ作成の成否 |
| `message` | string | 結果メッセージ |

### 処理内容

1. ユーザーの登録チャンネルを取得（0件ならエラー）
2. 期間を ISO 日付に変換
3. ジョブレコードを Datastore に作成（PENDING）
4. 進捗メッセージをユーザー DM に送信
5. 進捗メッセージの ts を Datastore に保存

---

## ProcessJobStepFunction

**ファイル**: `functions/process_job_step.ts`
**callback_id**: `process_job_step_function`

ジョブの全チャンネルを処理するメイン処理関数。

### 入力

なし（処理対象は Datastore から自動取得）

### 出力

| パラメータ | 型 | 説明 |
|---|---|---|
| `processed` | boolean | ジョブを処理したかどうか |

### 処理内容

1. PENDING/COLLECTING のジョブを Datastore から検索
2. 24時間タイムアウトチェック
3. 全チャンネルのメッセージ履歴をループで収集
4. 各チャンネル完了時に途中経過を保存
5. 全チャンネル完了時に JSON レポート生成 + アップロード + 完了通知

---

## ExportDataFunction

**ファイル**: `functions/export_data.ts`
**callback_id**: `export_data_function`

完了済みジョブのデータを JSON レポートとしてエクスポートする。

### 入力

| パラメータ | 型 | 必須 | 説明 |
|---|---|---|---|
| `job_id` | string | はい | エクスポート対象のジョブ ID |

### 出力

| パラメータ | 型 | 説明 |
|---|---|---|
| `success` | boolean | エクスポートの成否 |
| `summary` | string | サマリーメッセージ |

### 処理内容

1. ジョブレコードを Datastore から取得
2. ユーザー情報・ワークスペース情報を取得
3. JSON レポートを生成してアップロード
4. ジョブステータスを COMPLETED に更新
