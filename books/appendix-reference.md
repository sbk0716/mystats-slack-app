# Appendix: コマンド・API早見表

開発中に「あのコマンドは？」「このスコープは？」と迷ったとき用の逆引きリファレンスです。詳細な解説は各章を参照してください。

---

## 1. Slack CLI コマンド一覧

### プロジェクト管理

| コマンド | 説明 | よく使うオプション |
| --- | --- | --- |
| `slack create <name>` | プロジェクト作成 | `--template <url>` でカスタムテンプレートを指定 |
| `slack run` | ローカル開発サーバーを起動（ホットリロード対応） | なし（対話的にワークスペースを選択） |
| `slack deploy` | 本番環境へデプロイ | `--token <token>` でサービストークンを指定（CI/CD 用） |

### Trigger 管理

| コマンド | 説明 | よく使うオプション |
| --- | --- | --- |
| `slack trigger create` | Trigger を新規作成 | `--trigger-def <file>` で定義ファイルを指定、`--app local\|deployed` で環境を指定 |
| `slack trigger list` | Trigger 一覧を表示 | なし（対話的にワークスペースを選択） |
| `slack trigger info` | Trigger の詳細を表示 | `--trigger-id <id>` で対象を指定 |
| `slack trigger update` | Trigger を更新 | `--trigger-id <id> --trigger-def <file>` |
| `slack trigger delete` | Trigger を削除 | `--trigger-id <id>` で対象を指定 |

### Datastore 操作

| コマンド | 説明 | よく使うオプション |
| --- | --- | --- |
| `slack datastore put` | データを 1 件書き込む（Upsert 動作） | JSON 引数でデータストア名とアイテムを指定 |
| `slack datastore get` | プライマリキーで 1 件取得 | JSON 引数でデータストア名と ID を指定 |
| `slack datastore query` | 条件式で複数件検索 | JSON 引数で expression や expression_values を指定 |
| `slack datastore delete` | プライマリキーで 1 件削除 | JSON 引数でデータストア名と ID を指定 |

### 環境・認証・診断

| コマンド | 説明 | よく使うオプション |
| --- | --- | --- |
| `slack auth list` | 認証済みワークスペース一覧を表示 | なし |
| `slack auth token` | CI/CD 用サービストークンを生成 | なし（対話的に操作） |
| `slack env add` | 本番環境に環境変数を追加 | `<key> <value>` で変数名と値を指定 |
| `slack env list` | 本番環境の環境変数一覧を表示 | なし |
| `slack activity` | アプリのログを確認 | `--tail` でリアルタイム追跡 |
| `slack doctor` | 開発環境の診断を実行 | なし |
| `slack version` | Slack CLI のバージョンを表示 | なし |
| `slack app list` | インストール済みアプリ一覧を表示 | なし（対話的にワークスペースを選択） |
| `slack app delete` | 不要なアプリを削除 | なし（対話的にアプリを選択） |

---

## 2. Slack API メソッドと必要スコープ

MyStats で使用する API メソッドと必要スコープの対応表です。

| メソッド | 必要スコープ | MyStats での用途 |
| --- | --- | --- |
| `conversations.history` | `channels:history`, `groups:history` | ウォッチチャンネルのメッセージ履歴を取得 |
| `conversations.info` | `channels:read`, `groups:read` | チャンネル ID → チャンネル名の解決 |
| `chat.postMessage` | `chat:write` | ユーザーの DM にメッセージを投稿 |
| `chat.update` | `chat:write` | 既存メッセージを更新。**注意**: `channel` にはDMチャンネルID（`D...`）が必要 |
| `files.getUploadURLExternal` | `files:write` | ファイルアップロード用の一時 URL を取得（3 ステップの第 1 ステップ） |
| `files.completeUploadExternal` | `files:write` | アップロードを完了。**注意**: `channel_id` にユーザーIDは指定不可 |
| `auth.test` | なし | 認証情報（`team_id` 等）を取得。レポートのメタ情報に使用 |
| `conversations.open` | なし（Bot の DM は自動許可） | ユーザーとの DM チャンネル ID（`D...`）を取得 |
| `users.info` | `users:read` | ユーザー ID → ユーザー名の解決 |

---

## 3. Trigger 種別比較表

| 項目 | Link Trigger | Scheduled Trigger | Event Trigger | Webhook Trigger |
| --- | --- | --- | --- | --- |
| **API 名** | `TriggerTypes.Shortcut` | `TriggerTypes.Scheduled` | `TriggerTypes.Event` | `TriggerTypes.Webhook` |
| **起動方法** | URL クリック | 設定した時刻に自動実行 | Slack イベント発生時 | 外部からの HTTP POST |
| **ユーザー操作** | 必要（リンクをクリック） | 不要（自動実行） | 不要（イベント駆動） | 不要（外部システムが呼出） |
| **interactivity** | あり | なし | なし | なし |
| **フォーム表示** | 可能 | 不可 | 不可 | 不可 |
| **主なユースケース** | メニュー操作・手動実行 | バッチ処理・定期レポート | リアクティブ処理 | 外部システム連携 |

---

## 4. Datastore 操作チートシート

### 基本 CRUD 操作

**put（Upsert）**

```typescript
const result = await client.apps.datastore.put({
  datastore: "watched_channels",
  item: {
    id: "U01XXXX_C01XXXX",
    user_id: "U01XXXX",
    channel_id: "C01XXXX",
    added_at: new Date().toISOString(),
  },
});
```

**get（1 件取得）**

```typescript
const result = await client.apps.datastore.get({
  datastore: "watched_channels",
  id: "U01XXXX_C01XXXX",
});
```

**query（条件検索）**

```typescript
const result = await client.apps.datastore.query({
  datastore: "watched_channels",
  expression: "#uid = :uid",
  expression_attributes: { "#uid": "user_id" },
  expression_values: { ":uid": "U01XXXX" },
});
```

**delete（1 件削除）**

```typescript
const result = await client.apps.datastore.delete({
  datastore: "watched_channels",
  id: "U01XXXX_C01XXXX",
});
```

### Expression 演算子

| 演算子 | 使用例 | 説明 |
| --- | --- | --- |
| `=` | `#uid = :uid` | 等価比較 |
| `<>` | `#status <> :done` | 不等価比較 |
| `<`, `>`, `<=`, `>=` | `#count < :max` | 数値・文字列の比較 |
| `begins_with` | `begins_with(#name, :prefix)` | 前方一致 |
| `contains` | `contains(#text, :word)` | 部分一致 |
| `AND` | `#a = :x AND #b = :y` | 論理積 |
| `OR` | `#a = :x OR #b = :y` | 論理和 |

### 注意事項

- `result.response_metadata?.next_cursor` が存在する場合、追加データがあります（ページネーション）
- 属性名は `#` プレフィックス、値は `:` プレフィックスでプレースホルダーを定義します
- `slack run` と `slack deploy` では Datastore のデータは完全に分離されています
- **`limit` パラメータの注意**: `limit` は `expression` による **フィルタ適用前のスキャン数** を制限します。全件取得が必要な場合は `limit` を省略するか、`cursor` でページネーションしてください（第 12 章 Tip 2 参照）

---

## 5. Function パラメータリファレンス

MyStats の 4 つの Custom Function の入出力パラメータをまとめます。

### ManageChannelsFunction

**ファイル**: `functions/manage_channels.ts` / **callback_id**: `manage_channels_function`

| 入力 | 型 | 必須 | 説明 |
|---|---|---|---|
| `user_id` | user_id | はい | 操作を実行するユーザー |
| `operation` | string | はい | `"add"` / `"remove"` / `"list"` |
| `target_channel_id` | channel_id | いいえ | 対象チャンネル（add/remove 時のみ） |

| 出力 | 型 | 説明 |
|---|---|---|
| `message` | string | 操作結果のメッセージ |

### StartCollectionFunction

**ファイル**: `functions/start_collection.ts` / **callback_id**: `start_collection_function`

| 入力 | 型 | 必須 | 説明 |
|---|---|---|---|
| `user_id` | user_id | はい | 収集を依頼するユーザー |
| `period` | string | はい | `"today"` / `"this_week"` / `"custom"` |
| `date_from` | string | いいえ | カスタム期間の開始日 |
| `date_to` | string | いいえ | カスタム期間の終了日 |

| 出力 | 型 | 説明 |
|---|---|---|
| `success` | boolean | ジョブ作成の成否 |
| `message` | string | 結果メッセージ |

### ProcessJobStepFunction

**ファイル**: `functions/process_job_step.ts` / **callback_id**: `process_job_step_function`

入力パラメータなし（処理対象は Datastore から自動取得）

| 出力 | 型 | 説明 |
|---|---|---|
| `processed` | boolean | ジョブを処理したかどうか |

### ExportDataFunction

**ファイル**: `functions/export_data.ts` / **callback_id**: `export_data_function`

| 入力 | 型 | 必須 | 説明 |
|---|---|---|---|
| `job_id` | string | はい | エクスポート対象のジョブ ID |

| 出力 | 型 | 説明 |
|---|---|---|
| `success` | boolean | エクスポートの成否 |
| `summary` | string | サマリーメッセージ |

---

## 6. ユーティリティ関数リファレンス

### message_formatter.ts

ユーザーに DM で送信するメッセージ文字列を組み立てるモジュール。

| 関数 | 説明 |
|---|---|
| `formatProgressStart(params)` | データ収集開始時の進捗メッセージ |
| `formatProgressUpdate(params)` | 処理途中の進捗更新メッセージ |
| `formatCompletionSummary(params)` | 完了時のサマリー（棒グラフ付き） |
| `formatTimeoutError()` | タイムアウトエラーメッセージ |
| `formatApiError(error)` | API エラーメッセージ |
| `formatUploadError()` | ファイルアップロードエラーメッセージ |
| `formatNoChannelsError()` | チャンネル未登録エラーメッセージ |
| `formatChannelLimitError(current)` | チャンネル上限エラーメッセージ |
| `formatChannelAdded(name, count)` | チャンネル追加成功メッセージ |
| `formatChannelRemoved(count)` | チャンネル削除成功メッセージ |
| `formatChannelList(channels)` | チャンネル一覧メッセージ |

### period_resolver.ts

| 関数 | 説明 |
|---|---|
| `resolvePeriod(type, from?, to?, now?)` | `"today"` / `"this_week"` / `"custom"` → `{from, to}` |
| `periodToTimestamps(period)` | ISO 日付 → Unix タイムスタンプ（秒） |

### stats_aggregator.ts

| 関数/型 | 説明 |
|---|---|
| `SlackMessage` | Slack API のメッセージオブジェクト型 |
| `MessageDetail` | メッセージ詳細（レポートの messages セクション用） |
| `ChannelStats` | チャンネルごとの統計情報型 |
| `emptyChannelStats(id, name)` | 空の統計オブジェクトを生成 |
| `extractStatsFromMessages(msgs, userId, stats)` | メッセージから統計を抽出・蓄積 |

### json_builder.ts

| 関数 | 説明 |
|---|---|
| `buildJsonReport(stats, meta)` | 統計 + メタ情報 → JSON 文字列 |
| `buildFileName(userId, from, to)` | ファイル名生成（例: `mystats_U001_20240101_20240107.json`） |

### file_uploader.ts

| 関数 | 説明 |
|---|---|
| `uploadFileToSlack(client, userId, filename, content)` | 3 ステップ API でアップロード。失敗時はコードブロックで送信 |

### stats_helpers.ts

| 関数 | 説明 |
|---|---|
| `calculateTotals(stats)` | 全チャンネルの統計合計 + アクティブチャンネル数を計算 |

---

## 7. 参考リンク

| リソース | URL | 内容 |
| --- | --- | --- |
| Slack Platform 公式ドキュメント | https://api.slack.com/automation | 概要・チュートリアル・リファレンスの総合ポータル |
| Slack CLI リファレンス | https://api.slack.com/automation/cli | 全コマンドとオプションの詳細 |
| Slack API メソッド一覧 | https://api.slack.com/methods | 全メソッドのリファレンス |
| Deno 公式サイト | https://deno.land | Runtime ドキュメント・標準ライブラリ |
| Slack Developer Program | https://api.slack.com/developer-program | 開発用ワークスペースの取得 |
