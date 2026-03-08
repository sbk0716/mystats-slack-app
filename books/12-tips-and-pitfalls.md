# E2Eで学んだTipsと落とし穴

**目的**: MyStats アプリの E2E テスト中に発見した実践的な Tips とハマりやすいポイントを集約し、Slack Platform 開発で同じ罠にはまることを防ぐ

---

ここまでの章で MyStats アプリの実装からデプロイまでを完了しました。しかし、実際に `slack run` でアプリを動かし、E2E テストを通してみると、ドキュメントを読んだだけでは気付けない「落とし穴」がいくつも見つかりました。

本章では、E2E テストで発見した 8 つの Tip を紹介します。いずれも Slack Platform 開発者なら誰でもハマりうる問題であり、MyStats 以外のアプリにも汎用的に適用できます。

---

## Tip 1: SendMessage と SendDm — DM には専用 Function を使う

### 問題

Workflow 内でユーザーに DM を送信するとき、`Schema.slack.functions.SendMessage` の `channel_id` にユーザー ID を渡すと `parameter_validation_failed` エラーになります。

```typescript
// NG: エラーになる
MyWorkflow.addStep(Schema.slack.functions.SendMessage, {
  channel_id: MyWorkflow.inputs.user_id,  // U01234... はチャンネルIDではない
  message: "結果をお知らせします",
});
```

### 原因

`SendMessage` はチャンネルへの投稿専用の組み込み Function で、`channel_id` パラメータはチャンネル ID（`C...`）を期待します。ユーザー ID（`U...`）は型チェックで弾かれます。

Custom Function 内で使う `client.chat.postMessage` はユーザー ID を受け付けますが、Workflow のビルトイン Function はより厳格なバリデーションを行います。

### 解決策

DM 送信には専用の `Schema.slack.functions.SendDm` を使います。

```typescript
// OK: SendDm はユーザーIDを受け取る
MyWorkflow.addStep(Schema.slack.functions.SendDm, {
  user_id: MyWorkflow.inputs.user_id,
  message: "結果をお知らせします",
});
```

### 使い分けルール

| 用途 | 使う Function | パラメータ |
|---|---|---|
| チャンネルに投稿 | `SendMessage` | `channel_id`（`C...`） |
| ユーザーに DM | `SendDm` | `user_id`（`U...`） |

---

## Tip 2: DynamoDB scan の limit パラメータの罠

### 問題

Datastore の `query` で `limit: 1` を指定したにもかかわらず、条件に合致するレコードが 0 件で返ってくることがあります。

```typescript
// 意図: pending または collecting のジョブを 1 件だけ取得したい
const result = await client.apps.datastore.query({
  datastore: "collection_jobs",
  expression: "#s = :pending OR #s = :collecting",
  expression_attributes: { "#s": "status" },
  expression_values: { ":pending": "pending", ":collecting": "collecting" },
  limit: 1,  // これが罠
});

// result.items が空になることがある！
```

### 原因

Slack Platform の Datastore は DynamoDB ベースです。DynamoDB の `limit` パラメータは、**フィルタ式の適用前にスキャンするアイテム数** を制限します。フィルタ適用後の結果件数ではありません。

つまり `limit: 1` の場合：

1. テーブルから最初の 1 件をスキャンする
2. その 1 件にフィルタ式（`status = pending OR status = collecting`）を適用する
3. フィルタに合致しなければ、結果は 0 件で返る

テーブルに `completed` のジョブが先にスキャンされると、`pending` のジョブが存在していても結果は空になります。

### 解決策

`limit` を指定せずにクエリを実行し、結果の最初の 1 件を使います。

```typescript
const result = await client.apps.datastore.query({
  datastore: "collection_jobs",
  expression: "#s = :pending OR #s = :collecting",
  expression_attributes: { "#s": "status" },
  expression_values: { ":pending": "pending", ":collecting": "collecting" },
  // limit を指定しない
});

const job = result.items[0];  // 最初の 1 件を使う
```

### 覚えておくこと

- DynamoDB の `limit` = スキャン数の制限 ≠ 結果件数の制限
- `expression`（フィルタ式）は `limit` 適用後に評価される
- 「1 件だけ欲しい」場合でも `limit: 1` は使わない方が安全

---

## Tip 3: chat.update にはDMチャンネルIDが必要

### 問題

進捗メッセージをリアルタイムに更新しようとして `chat.update` を使ったが、DM に送信したメッセージを更新できない。

```typescript
// NG: ユーザーIDでは chat.update は動かない
await client.chat.update({
  channel: job.user_id,       // "U01234..." → エラー
  ts: job.progress_ts,
  text: "進捗: 3/5 チャンネル完了",
});
```

### 原因

`chat.update` の `channel` パラメータは **DM チャンネル ID**（`D...`で始まる）を要求します。ユーザー ID（`U...`）は受け付けません。

一方、`chat.postMessage` はユーザー ID を `channel` に指定できます（Slack が自動的に DM チャンネルを解決します）。この挙動の違いが混乱の原因です。

| メソッド | ユーザーID（`U...`）を渡せるか |
|---|---|
| `chat.postMessage` | OK（自動でDMに変換される） |
| `chat.update` | NG（DMチャンネルID `D...` が必要） |

### 解決策

2 つのアプローチがあります。

**方法 A: `conversations.open` で DM チャンネル ID を取得**

```typescript
const dmResp = await client.conversations.open({ users: userId });
const dmChannelId = dmResp.ok ? dmResp.channel?.id : userId;

await client.chat.update({
  channel: dmChannelId,  // "D01234..." で動作する
  ts: job.progress_ts,
  text: "進捗: 3/5 チャンネル完了",
});
```

**方法 B: `chat.postMessage` で毎回新規メッセージを投稿（シンプル）**

```typescript
await client.chat.postMessage({
  channel: userId,  // ユーザーIDで OK
  text: "進捗: 3/5 チャンネル完了",
});
```

MyStats では方法 B を採用しました。実装がシンプルで、DM チャンネル ID の管理が不要です。進捗メッセージが複数投稿されますが、ユーザーにとっては新しい通知が届く方がわかりやすいという判断です。

---

## Tip 4: files.completeUploadExternal の channel_id の挙動

### 問題

3 ステップファイルアップロードの Step 3 (`files.completeUploadExternal`) で、`channel_id` にユーザー ID を渡すとエラーになります。

```typescript
// NG: ユーザーIDでは completeUploadExternal が失敗する
await client.files.completeUploadExternal({
  files: [{ id: fileId, title: "report.json" }],
  channel_id: userId,  // "U01234..." → エラー
});
```

### 原因

`completeUploadExternal` の `channel_id` はチャンネル ID（`C...`）のみを受け付けます。ユーザー ID は受け付けず、DM チャンネル ID（`D...`）でも動作が不安定です。

### 解決策

`channel_id` を省略してアップロードを完了し、レスポンスの `permalink` を `chat.postMessage` で共有します。

```typescript
// Step 3: channel_id なしでアップロード完了
const completeRes = await client.files.completeUploadExternal({
  files: [{ id: fileId, title: filename }],
  // channel_id を指定しない → ファイルだけ作成される
});

// permalink を DM で共有
const permalink = completeRes.files?.[0]?.permalink;
if (permalink) {
  await client.chat.postMessage({
    channel: userId,
    text: `レポートファイル: ${permalink}`,
  });
}
```

さらに、アップロード自体が失敗した場合のフォールバックとして、JSON の内容をコードブロックで送信する仕組みも用意しておくと堅牢です。

---

## Tip 5: conversations.history には Bot のチャンネル参加が必須

### 問題

`conversations.history` を呼び出すと `not_in_channel` エラーが返る。スコープ（`channels:history`）は正しく設定しているのに動かない。

### 原因

`conversations.history` は、**Bot がそのチャンネルに参加していないと使えません**。これはパブリックチャンネルでもプライベートチャンネルでも同じです。スコープはあくまで「API を呼び出す権限」であり、「チャンネルの中身を見る権限」ではありません。

### 解決策

対象チャンネルで `/invite @MyStats`（Bot 名）を実行して、Bot をチャンネルに招待します。

```
/invite @MyStats
```

### 設計上の工夫

MyStats では、チャンネル管理機能でウォッチチャンネルを追加する際に以下の対策を講じています。

1. **`not_in_channel` エラーをスキップ扱いにする**: 収集時にこのエラーが出たチャンネルは、データなしとしてスキップし、他のチャンネルの収集は続行する
2. **ユーザーへのガイダンス**: エラー発生時に「Bot をチャンネルに招待してください」というメッセージを通知する

```typescript
import { SlackErrorCode } from "../types/errors.ts";

if (error === SlackErrorCode.NOT_IN_CHANNEL) {
  // このチャンネルをスキップして次へ
  completedStats.push(emptyChannelStats(channelId, channelName));
}
```

> **Note**: `SlackErrorCode` は `types/errors.ts` で定義した定数オブジェクトです。`CHANNEL_NOT_FOUND`、`NOT_IN_CHANNEL`、`IS_ARCHIVED`、`RATELIMITED` の 4 つのエラーコードを定数化しています。文字列リテラルの代わりに定数を使うことで、タイプミスを防ぎ、エラーコードの一覧を一箇所で管理できます。

---

## Tip 6: Scheduled Trigger の有効な frequency 設定

### 問題

Scheduled Trigger で毎分実行したくて `frequency: { type: "every_minute" }` を指定したが、Trigger 作成時に `invalid_arguments` エラーになる。

```
error: invalid_arguments
```

### 原因

`every_minute` は有効な `frequency.type` ではありません。一部のドキュメントや古いサンプルコードに記載されている場合がありますが、実際の Slack API では受け付けられません。

### 有効な frequency type

| type | 実行間隔 | 最短設定 |
|---|---|---|
| `hourly` | 毎時 | `repeats_every: 1`（1 時間ごと） |
| `daily` | 毎日 | `repeats_every: 1`（毎日） |
| `weekly` | 毎週 | `on_days: ["Monday"]`（週 1 回） |
| `monthly` | 毎月 | （月 1 回） |
| `once` | 1 回だけ | （指定日時に 1 回） |

### 解決策

最短の実行間隔は `hourly` + `repeats_every: 1` です。MyStats では平日朝の定期実行で十分なため、`weekly` + `on_days` を使用しています。

```typescript
schedule: {
  start_time: "2026-03-09T08:00:00+09:00",
  frequency: {
    type: "weekly",
    on_days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    repeats_every: 1,
  },
},
```

### ジョブキュー設計への影響

MyStats では 1 回の実行で全チャンネルを一括処理する設計のため、`weekly` の頻度で十分です。以下のように対応しています。

1. **手動トリガーの併用**: テスト時や急ぎの場合は、Link Trigger（手動トリガー）で即時実行
2. **ユーザーへの所要時間提示**: 収集開始時に「完了までの目安時間」を DM で通知
3. **`start_time` は固定の日時文字列**: `+09:00` で JST を明示し、朝 8:00 に実行。デプロイ時に未来の日時に更新すること（過去の日時はエラー）

---

## Tip 7: ビルトイン Function が要求するスコープ

### 問題

manifest.ts に `chat:write` スコープだけを設定して `slack run` すると、以下のバリデーションエラーが発生する。

```
🚫 The provided manifest file does not validate against schema.
   Slack Function `send_message` requires scopes that are not present
   in bot_scopes: [chat:write.public]. To use this function, add these
   bot scopes to your manifest. (missing_scopes_for_builtin)
```

### 原因

`Schema.slack.functions.SendMessage` はパブリックチャンネルへの投稿もサポートするため、`chat:write` に加えて `chat:write.public` スコープを要求します。このチェックは **マニフェストのバリデーション時**（`slack run` 直後）に行われるため、実際にパブリックチャンネルに投稿するかどうかに関係なくスコープが必要です。

### 解決策

manifest.ts の `botScopes` にビルトイン Function が要求するスコープをすべて含めます。

```typescript
botScopes: [
  "chat:write",
  "chat:write.public",  // SendMessage が要求する
],
```

### 確認方法

エラーメッセージに不足スコープが明示されるので、そのまま追加すれば解決します。ビルトイン Function（`SendMessage`、`SendDm`、`AddReaction` など）を使う際は、公式ドキュメントで必要スコープを事前に確認しておくと安全です。

---

## Tip 8: 企業プロキシ（Netskope）と DENO_CERT

### 問題

企業ネットワーク環境で `slack run` を実行すると、TLS/SSL 関連のエラーが発生する。

```
error: error sending request for url: certificate verify failed
  UnknownIssuer
```

### 原因

企業環境では Netskope や Zscaler などのセキュリティプロキシが TLS 通信を中間者検査（MITM inspection）しています。これらのプロキシは独自のルート CA 証明書を使用して通信を暗号化しますが、Deno はデフォルトではこのカスタム CA 証明書を信頼しません。

### 解決策

`DENO_CERT` 環境変数に企業の CA 証明書のパスを設定します。

```bash
# Netskope の場合
export DENO_CERT="/Library/Application Support/Netskope/STAgent/download/nscacert.pem"

# その後に slack run を実行
slack run
```

### 証明書の見つけ方

- **Netskope**: `/Library/Application Support/Netskope/STAgent/download/nscacert.pem`
- **Zscaler**: IT 部門に確認（通常は `/etc/ssl/certs/` 配下にインストールされる）
- **その他**: IT 部門からルート CA 証明書を入手し、任意のパスに配置

### 恒久的な設定

毎回 `export` するのが面倒な場合は、シェルの設定ファイルに追記します。

```bash
# ~/.zshrc または ~/.bashrc に追加
export DENO_CERT="/Library/Application Support/Netskope/STAgent/download/nscacert.pem"
```

---

## 今後の改修ポイント

MyStats アプリは E2E テストを通過し本番デプロイも完了していますが、プロダクション品質をさらに高めるための改善余地は数多く残っています。ここでは、コードベースを分析して洗い出した改修ポイントを 6 つのカテゴリに分類し、優先度とともに整理します。

今すぐ対応が必要なものではありませんが、アプリの利用者が増えたときや、機能追加を行う際の指針として活用してください。

---

### エラーハンドリング・堅牢性

| 項目 | 優先度 | 対象ファイル | 概要 |
|---|---|---|---|
| `JSON.parse` の安全化 | 高 | `process_job_step.ts`, `start_collection.ts` | Datastore から取得した JSON 文字列（`channel_ids`, `partial_stats`, `completed_stats`）の `JSON.parse` を try-catch で囲む。データ破損時にクラッシュではなく FAILED に遷移させる |
| カスタム期間の日付バリデーション | 高 | `period_resolver.ts` | `date_from > date_to`（日付の逆転）をチェックし、不正な場合はエラーを返す |
| DM 送信失敗のログ出力 | 中 | `process_job_step.ts` | `notifyUser()` / `updateProgress()` 内の `chat.postMessage` が失敗した場合にエラーログを出力する。現状は失敗が完全に無視されている |
| メッセージ長の上限チェック | 低 | `message_formatter.ts` | チャンネル数が多い場合に Slack の文字数制限（40,000 字）を超えないよう、チャンネルリストを途中で省略する制御を追加 |

**具体例**: `process_job_step.ts` で `JSON.parse(job.channel_ids)` が直接呼ばれている箇所は、以下のように安全化できます。

```typescript
let channelIds: string[];
try {
  channelIds = JSON.parse(job.channel_ids);
} catch {
  // データ破損時はジョブを FAILED にして終了
  await updateJob(client, job, { status: JobStatus.FAILED, error_message: "channel_ids の JSON が不正です" });
  return { outputs: {} };
}
```

---

### テストの拡充

| 項目 | 優先度 | 概要 |
|---|---|---|
| ジョブライフサイクル統合テスト | 高 | ジョブ作成（`start_collection`）→ ステップ処理（`process_job_step`）→ エクスポート（`export_data`）の一連の流れを通しでテストする。現在は各関数が個別にテストされているが、状態遷移の結合テストがない |
| レートリミットリトライ上限テスト | 中 | `callHistoryWithRetry` の 3 回リトライがすべて失敗した場合に、ジョブが FAILED になることを検証するテスト |
| `chat.postMessage` 失敗テスト | 中 | DM 送信が `{ok: false}` を返した場合の挙動を検証。通知が届かなくてもジョブ処理自体は継続することを確認 |
| 最大チャンネル数境界テスト | 低 | `MAX_CHANNELS`（10 件）ちょうどでの登録・追加拒否の挙動を検証 |
| 不正メッセージ構造テスト | 低 | `user`, `ts`, `text` フィールドが欠落した Slack メッセージオブジェクトを `extractStatsFromMessages` に渡した場合の挙動を検証 |

---

### コード品質

| 項目 | 優先度 | 概要 |
|---|---|---|
| `any` 型の排除 | 中 | `process_job_step.ts` や `manage_channels.ts` で多用されている `deno-lint-ignore no-explicit-any` を削減する。Slack Client の型定義インターフェースを作成し、型安全性を向上させる |
| ジョブ更新パターンの統一 | 中 | ジョブの Datastore 更新が `updateJob()` ヘルパーを経由する箇所と直接 `datastore.put` を呼ぶ箇所が混在している。すべて `updateJob()` 経由に統一する |
| 定数の環境変数化 | 低 | `HISTORY_LIMIT`（15）, `JOB_TIMEOUT_HOURS`（24）, `API_WAIT_MS`（1000）などの定数を `env` から上書き可能にし、ワークスペース規模に応じたチューニングを容易にする |

---

### 機能面の改善

| 項目 | 優先度 | 概要 |
|---|---|---|
| ジョブキャンセル機能 | 中 | 実行中のジョブをユーザーが中止できるようにする。新しい Workflow と Trigger を追加し、ジョブの `status` を `CANCELLED` に更新する |
| 重複ジョブ検出 | 中 | 同一ユーザー・同一期間で PENDING / COLLECTING のジョブが既に存在する場合に警告メッセージを返し、無駄な二重実行を防止 |
| 失敗ジョブの途中再開 | 中 | `current_channel_index` と `completed_stats` を利用して、処理済みチャンネルをスキップし途中から再開できるようにする。長時間ジョブの全やり直しを回避 |
| 定期レポート機能 | 低 | 毎週自動でレポートを生成・DM 配信するオプション。Scheduled Trigger + ユーザー設定の Datastore で実現可能 |
| タイムゾーン対応 | 低 | 「今日」「今週」の日付計算にワークスペースのタイムゾーン（`team.info` API）を使用し、サーバー時刻とのずれを解消 |

---

### パフォーマンス・スケーラビリティ

| 項目 | 優先度 | 概要 |
|---|---|---|
| チャンネル名の一括取得 | 中 | `resolveChannelName()` がチャンネルごとに `conversations.info` を呼んでおり、10 チャンネルで 10 回の API コールが発生する。ジョブ開始時に一括取得してキャッシュすることで API 消費を削減 |
| レポートのメッセージ件数上限 | 中 | `message_details` 配列が無制限に成長する。上限（例: 1,000 件）を設け、超過分はカウントのみ記録する方式にしてメモリ圧迫を防止 |
| `completed_stats` の差分更新 | 低 | チャンネル完了ごとに全統計を JSON に再シリアライズして Datastore に保存している。チャンネル数が多い場合に書き込みサイズが増大するため、差分追記方式の検討が有効 |

---

### セキュリティ・プライバシー

| 項目 | 優先度 | 概要 |
|---|---|---|
| エクスポート時のユーザー所有権チェック | 高 | `export_data.ts` でジョブの `user_id` と実行ユーザーの一致を検証していない。他ユーザーの `job_id` を指定されると、そのユーザーの統計データにアクセスできてしまう |
| 古いジョブデータの自動削除 | 高 | Datastore にジョブデータが蓄積し続ける。`process_job_step` の冒頭で「作成から 90 日以上経過した completed / failed ジョブを削除する」クリーンアップ処理を追加 |
| ユーザー単位のジョブ数制限 | 中 | 同時実行ジョブ数に制限がないため、1 ユーザーが大量のジョブを投入してリソースを独占できる。`start_collection` で既存ジョブ数をチェックし、上限（例: 3 件）を超える場合は拒否 |
| メッセージプレビューの機密情報マスク | 中 | `text_preview`（先頭 100 文字）にメールアドレスや API キーなどの機密情報が含まれる可能性がある。正規表現でパターンマッチし、`***` でマスクする処理を追加 |

---

## まとめ

本章で紹介した 8 つの Tip はいずれも、**ドキュメントだけでは気付けない実行時の挙動** に起因するものです。

| Tip | 要約 |
|---|---|
| 1 | DM には `SendDm` を使う（`SendMessage` ではない） |
| 2 | DynamoDB の `limit` はスキャン数制限（フィルタ前） |
| 3 | `chat.update` には DM チャンネル ID が必要 |
| 4 | `completeUploadExternal` は `channel_id` なしで呼ぶ |
| 5 | `conversations.history` には Bot のチャンネル参加が必須 |
| 6 | `every_minute` は無効。最短は `hourly` |
| 7 | ビルトイン Function が要求するスコープを manifest に追加する |
| 8 | 企業プロキシでは `DENO_CERT` を設定する |

これらの問題を発見できたのは、ユニットテストだけでなく **E2E テスト**（`slack run` での実際のワークスペースでのテスト）を実施したからです。Slack Platform 開発では、API の実際の挙動やプラットフォームの制約は実行してみないとわからないことが多くあります。

アプリを `slack deploy` する前に、必ず `slack run` で E2E テストを通すことを強くお勧めします。

また、本章の後半で整理した「今後の改修ポイント」は、MyStats をプロダクション品質に引き上げるためのロードマップです。特に **セキュリティ・プライバシー** カテゴリの高優先度項目（ユーザー所有権チェック、古いデータの自動削除）は、利用者が増える前に対応しておくことを推奨します。
