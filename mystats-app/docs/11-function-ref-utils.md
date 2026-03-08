# ユーティリティ関数リファレンス

## message_formatter.ts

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

---

## period_resolver.ts

期間タイプを具体的な日付範囲に変換するモジュール。

| 関数 | 説明 |
|---|---|
| `resolvePeriod(type, from?, to?, now?)` | `"today"` / `"this_week"` / `"custom"` → `{from, to}` |
| `periodToTimestamps(period)` | ISO 日付 → Unix タイムスタンプ（秒） |

**this_week の計算**: 月曜日〜日曜日（日曜日は前の月曜日からの週に含まれる）

---

## stats_aggregator.ts

Slack メッセージから統計情報を抽出するモジュール。

| 関数/型 | 説明 |
|---|---|
| `SlackMessage` | Slack API のメッセージオブジェクト型 |
| `MessageDetail` | メッセージ詳細（レポートの messages セクション用） |
| `ChannelStats` | チャンネルごとの統計情報型 |
| `emptyChannelStats(id, name)` | 空の統計オブジェクトを生成 |
| `extractStatsFromMessages(msgs, userId, stats)` | メッセージから統計を抽出・蓄積 |

**統計のカウントロジック**:

| 項目 | 条件 |
|---|---|
| メッセージ送信 | `user === userId` かつ `subtype === undefined` |
| メンション受信 | `text` に `<@userId>` が含まれる |
| リアクション付与 | `reaction.users` に `userId` が含まれる |
| リアクション受信 | 自分のメッセージへの全リアクション数 |
| スレッド参加 | `reply_users` に `userId` が含まれる |
| ファイル共有 | 自分のメッセージの `files.length` |

---

## json_builder.ts

統計データから JSON レポートを構築するモジュール。

| 関数 | 説明 |
|---|---|
| `buildJsonReport(stats, meta)` | 統計 + メタ情報 → JSON 文字列 |
| `buildFileName(userId, from, to)` | ファイル名生成（例: `mystats_U001_20240101_20240107.json`） |

---

## file_uploader.ts

JSON ファイルを Slack にアップロードするモジュール。

| 関数 | 説明 |
|---|---|
| `uploadFileToSlack(client, userId, filename, content)` | 3ステップ API でアップロード。失敗時はコードブロックで送信 |

---

## stats_helpers.ts

統計データの合計計算を行う共通ユーティリティ。

| 関数 | 説明 |
|---|---|
| `calculateTotals(stats)` | 全チャンネルの統計合計 + アクティブチャンネル数を計算 |

`message_formatter.ts` と `json_builder.ts` から共通で使用される。
