# JSONエクスポートとファイルアップロード

**目的**: 収集した活動データを構造化された JSON 形式で出力し、Slack の 3 ステップファイルアップロード API を使ってユーザーの DM にレポートファイルを配信する一連のパイプラインを実装する

---

前章までで、チャンネルごとのメッセージ収集とデータ集計の仕組みを構築しました。しかし、集計データが Datastore に保存されているだけでは、ユーザーにとっての価値はありません。本章では、収集した活動データを **JSON ファイルとしてエクスポート** し、ユーザーの DM に直接配信する機能を実装します。

このエクスポート機能は MyStats アプリの「最終出力」に相当する重要なパートです。ユーザーが受け取る JSON ファイルは、そのまま外部ツールに取り込んだり、スプレッドシートで分析したり、チーム内で共有したりできる汎用的なフォーマットになります。本章を通じて、Slack Platform における **ファイル生成・アップロード・DM 配信** の一連のパターンを習得しましょう。

---

## エクスポートの全体像

まず、データエクスポートの全体的な流れを把握します。エクスポートは以下の 4 つのステージで構成されます。ジョブの集計結果（completed_stats）から JSON 文字列をメモリ上で生成し、3 ステップファイルアップロード API で Slack にアップロードし、ユーザーの DM にファイルとサマリーメッセージを配信します。

```
completed_stats (job aggregation result)
    |
    v
Generate JSON string (in memory)
    |
    v
3-step file upload API
    |
    v
Post file + summary message to user DM
```

ここで重要な設計判断が 1 つあります。**中間ファイルをどこにも保存しない** という方針です。

Slack Platform（Deno SDK）の実行環境には永続的なファイルシステムがありません。AWS Lambda のような短命な実行環境で動作するため、ローカルにファイルを書き出すという選択肢はそもそも存在しません。しかし、これはむしろシンプルな設計を促す制約です。JSON 文字列をメモリ上で生成し、そのままバイト列に変換してアップロードする。この「中間ストレージなし」のアプローチにより、ファイルの残留やクリーンアップの問題を気にする必要がなくなります。

データの流れを関数の責務で分解すると、以下のようになります。

| ステージ | 担当モジュール | 入力 | 出力 |
|---|---|---|---|
| JSON 生成 | `utils/json_builder.ts` | `ChannelStats[]` + `ReportMeta` | JSON 文字列 |
| ファイルアップロード | `utils/file_uploader.ts` | JSON 文字列 + ファイル名 + ユーザー ID | なし（副作用のみ） |
| オーケストレーション | `functions/export_data.ts` | ジョブ ID | 成功フラグ + サマリー文字列 |

`json_builder.ts` と `file_uploader.ts` は純粋なユーティリティとして分離し、`export_data.ts` がそれらを組み合わせてエクスポート処理全体を制御します。この責務分離により、JSON フォーマットの変更やアップロード方式の変更が互いに影響しません。

---

## JSON 出力フォーマット設計

JSON レポートのフォーマットは、エクスポート機能の「契約」です。一度ユーザーに配信し始めると、フォーマットの破壊的変更は既存の分析スクリプトやスプレッドシートのインポート設定を壊す可能性があります。そのため、最初の設計段階で構造を慎重に決めておく必要があります。

### 完全なスキーマ

MyStats が出力する JSON レポートの完全な構造は以下のとおりです。

```json
{
  "meta": {
    "app_version": "1.0.0",
    "generated_at": "2026-03-05T09:00:00Z",
    "user_id": "U012AB3CD",
    "user_name": "shibaki",
    "workspace_id": "T012AB3CD",
    "period_from": "2026-02-28",
    "period_to": "2026-03-05",
    "watched_channels_count": 3
  },
  "summary": {
    "total_messages_sent": 42,
    "total_mentions_received": 8,
    "total_reactions_given": 28,
    "total_reactions_received": 15,
    "total_thread_participations": 12,
    "total_files_shared": 3,
    "channels_active": 3
  },
  "channels": [
    {
      "channel_id": "C034EF5GH",
      "channel_name": "dev-team",
      "messages_sent": 24,
      "mentions_received": 5,
      "reactions_given": 18,
      "reactions_received": 9,
      "thread_participations": 7,
      "files_shared": 2,
      "activity_percentage": 57.1
    }
  ],
  "messages": [
    {
      "ts": "1740737523.001200",
      "channel_id": "C034EF5GH",
      "channel_name": "dev-team",
      "text_preview": "PRのレビューありがとうございます。",
      "is_thread_reply": false,
      "has_file": false,
      "datetime": "2026-02-28T10:12:03Z"
    }
  ]
}
```

### 各セクションの役割

この JSON は 4 つのトップレベルセクションで構成されています。それぞれの目的と設計意図を確認しましょう。

#### meta セクション

以下は `meta` セクションの構造です。レポート自体のメタデータ（いつ、誰の、どの期間のデータか）を格納します。

```json
"meta": {
  "app_version": "1.0.0",
  "generated_at": "2026-03-05T09:00:00Z",
  "user_id": "U012AB3CD",
  "user_name": "shibaki",
  "workspace_id": "T012AB3CD",
  "period_from": "2026-02-28",
  "period_to": "2026-03-05",
  "watched_channels_count": 3
}
```

各フィールドの詳細は以下のとおりです。

| フィールド | 型 | 説明 |
|---|---|---|
| `app_version` | string | MyStats アプリのバージョン。フォーマット変更時の互換性判定に使用 |
| `generated_at` | string (ISO 8601) | レポート生成日時。UTC で記録 |
| `user_id` | string | 対象ユーザーの Slack ID |
| `user_name` | string | 対象ユーザーの表示名 |
| `workspace_id` | string | ワークスペース ID。マルチワークスペース対応時に必要 |
| `period_from` | string (YYYY-MM-DD) | 集計期間の開始日 |
| `period_to` | string (YYYY-MM-DD) | 集計期間の終了日 |
| `watched_channels_count` | number | ウォッチ対象チャンネル数 |

`app_version` を含めている理由は、将来のフォーマット変更に備えるためです。たとえば、バージョン 2.0.0 で `messages` セクションに新しいフィールドを追加した場合、パーサー側で `app_version` を見て処理を分岐できます。

#### summary セクション

```json
"summary": {
  "total_messages_sent": 42,
  "total_mentions_received": 8,
  "total_reactions_given": 28,
  "total_reactions_received": 15,
  "total_thread_participations": 12,
  "total_files_shared": 3,
  "channels_active": 3
}
```

`summary` セクションはすべてのチャンネルの集計値を合算した **全体サマリー** です。ユーザーが最初に確認する「概要」に相当します。

| フィールド | 型 | 説明 |
|---|---|---|
| `total_messages_sent` | number | 送信メッセージ総数 |
| `total_mentions_received` | number | メンション受信総数 |
| `total_reactions_given` | number | 付与したリアクション総数 |
| `total_reactions_received` | number | 受け取ったリアクション総数 |
| `total_thread_participations` | number | スレッド参加総数 |
| `total_files_shared` | number | 共有ファイル総数 |
| `channels_active` | number | 1 件以上メッセージを送信したチャンネル数 |

`channels_active` は `watched_channels_count`（meta セクション）と必ずしも一致しません。ウォッチ対象に登録していても、集計期間中にメッセージを送信していないチャンネルは `channels_active` にカウントされません。この違いにより、「登録しているが活動していないチャンネル」を可視化できます。

#### channels セクション

```json
"channels": [
  {
    "channel_id": "C034EF5GH",
    "channel_name": "dev-team",
    "messages_sent": 24,
    "mentions_received": 5,
    "reactions_given": 18,
    "reactions_received": 9,
    "thread_participations": 7,
    "files_shared": 2,
    "activity_percentage": 57.1
  }
]
```

`channels` セクションはチャンネルごとの内訳です。配列は **`messages_sent` の降順** でソートされます。最もアクティブなチャンネルが先頭に来るため、ユーザーは自分の活動の偏りをひと目で把握できます。

`activity_percentage` は、そのチャンネルの `messages_sent` が全体の `total_messages_sent` に占める割合をパーセンテージで示します。小数点第 1 位まで表示し、すべてのチャンネルの合計がおおよそ 100% になります（丸め誤差あり）。

#### messages セクション

```json
"messages": [
  {
    "ts": "1740737523.001200",
    "channel_id": "C034EF5GH",
    "channel_name": "dev-team",
    "text_preview": "PRのレビューありがとうございます。",
    "is_thread_reply": false,
    "has_file": false,
    "datetime": "2026-02-28T10:12:03Z"
  }
]
```

`messages` セクションは個別メッセージのリストです。配列は **`datetime` の昇順**（時系列）でソートされます。

| フィールド | 型 | 説明 |
|---|---|---|
| `ts` | string | Slack のメッセージタイムスタンプ（一意識別子） |
| `channel_id` | string | メッセージが投稿されたチャンネルの ID |
| `channel_name` | string | チャンネル名（人間が読みやすい形式） |
| `text_preview` | string | メッセージ本文の先頭 100 文字。プライバシーへの配慮と JSON サイズの抑制のため、全文は含めない |
| `is_thread_reply` | boolean | スレッド内の返信かどうか |
| `has_file` | boolean | ファイルが添付されているかどうか |
| `datetime` | string (ISO 8601) | メッセージの投稿日時。UTC で記録 |

`text_preview` を先頭 100 文字に制限しているのは 2 つの理由があります。第一に、プライバシーの観点です。エクスポートされた JSON ファイルがユーザーの手元に残るため、長文のメッセージがそのまま含まれるのは望ましくありません。第二に、JSON ファイルのサイズ抑制です。数千件のメッセージが含まれる場合、全文を格納するとファイルサイズが大幅に増加します。

### ファイル命名規則

出力するファイル名は以下の規則に従います。

```
mystats_{user_id}_{from_YYYYMMDD}_{to_YYYYMMDD}.json
```

具体例:

```
mystats_U012AB3CD_20260228_20260305.json
```

この命名規則には 3 つの情報が含まれます。

1. **プレフィックス `mystats_`**: MyStats アプリが生成したファイルであることを明示
2. **ユーザー ID**: 誰のレポートかを識別（表示名は変更される可能性があるため ID を使用）
3. **期間**: いつからいつまでのデータかを日付で示す

日付部分にハイフンを含めないのは、ファイル名の可読性と一般的な命名慣習に合わせるためです。`20260228` のような形式は ISO 8601 の基本形式（Basic format）に準拠しており、ファイルシステム上での取り扱いが容易です。

---

## json_builder.ts の実装

JSON レポートの構造が決まったところで、実際に JSON 文字列を組み立てるユーティリティ関数を実装します。

### 型定義

まず、入力データの型を定義します。`ChannelStats` と `MessageDetail` は第 8 章で `stats_aggregator.ts` に定義済みなので、それを import して使います。`ReportMeta` はこのファイルで新たに定義します。

```typescript
// utils/json_builder.ts
import type { ChannelStats, MessageDetail } from "./stats_aggregator.ts";
import { calculateTotals } from "./stats_helpers.ts";

// ChannelStats / MessageDetail は stats_aggregator.ts からインポート
// （型の構造は第 8 章を参照）

export interface ReportMeta {
  user_id: string;
  user_name: string;
  workspace_id: string;
  period_from: string;
  period_to: string;
}
```

`ChannelStats` はチャンネル単位の集計結果を表現します。`message_details` フィールドにはそのチャンネル内の個別メッセージ情報が配列として含まれます。この構造は、データ収集処理がチャンネルごとに実行される設計と自然に対応しています。

`ReportMeta` はレポートのメタ情報です。フィールド名を JSON 出力と同じ snake_case にしているため、変換の手間がかかりません。

### buildJsonReport 関数

> 📁 完全なコードは `utils/json_builder.ts` を参照してください。

```typescript
// utils/json_builder.ts — buildJsonReport の要点
export function buildJsonReport(channelStats: ChannelStats[], meta: ReportMeta): string {
  const totals = calculateTotals(channelStats);   // stats_helpers.ts の共通関数
  const channels = /* messages_sent の降順ソート + activity_percentage 計算 */;
  const allMessages = channelStats.flatMap(c => c.message_details)
    .sort((a, b) => a.datetime.localeCompare(b.datetime));  // 時系列順
  return JSON.stringify({ meta: { ... }, summary: { ... }, channels, messages: allMessages }, null, 2);
}
```

この関数の処理を段階的に解説します。

### calculateTotals による集計

`summary` セクションの合計値は `utils/stats_helpers.ts` の `calculateTotals()` 関数で一括計算しています。この関数は `message_formatter.ts` のサマリー表示でも共通利用されており、同じ集計ロジックを複数箇所に書く必要がなくなります。

### activity_percentage の計算

```typescript
activity_percentage: totals.totalMessages > 0
  ? Math.round((c.messages_sent / totals.totalMessages) * 1000) / 10
  : 0,
```

`activity_percentage` の計算では、`Math.round` を使って小数点第 1 位までに丸めています。`* 1000 / 10` というパターンは、JavaScript で小数点第 1 位までの丸めを行う定石です。

具体例で計算を追ってみましょう。あるチャンネルの `messages_sent` が 24、全体の `totalMessages` が 42 の場合:

1. `24 / 42 = 0.5714285...`
2. `0.5714285... * 1000 = 571.4285...`
3. `Math.round(571.4285...) = 571`
4. `571 / 10 = 57.1`

結果として `57.1` が得られます。`totalMessages` が 0 の場合（すべてのチャンネルでメッセージがない場合）はゼロ除算を避けるために `0` を返します。

### メッセージの統合とソート

```typescript
const allMessages = channelStats
  .flatMap((c) =>
    c.message_details.map((m) => ({
      ...m,
      reactions_received: 0,
    }))
  )
  .sort((a, b) => a.datetime.localeCompare(b.datetime));
```

`flatMap` を使って、チャンネルごとに分かれていたメッセージを 1 つの配列に統合しています。`flatMap` は `map` + `flat(1)` の省略形で、各チャンネルのメッセージ配列を展開して 1 次元の配列にまとめます。

ソートには `localeCompare` を使用しています。`datetime` フィールドが ISO 8601 形式であるため、文字列としての辞書順比較が時系列順と一致します。これは ISO 8601 の設計上の利点です。

### JSON.stringify のフォーマット

```typescript
return JSON.stringify(report, null, 2);
```

第 3 引数の `2` は、インデント幅を 2 スペースに指定しています。これにより、出力される JSON は人間が読みやすい整形済みの形式になります。ファイルサイズを最小化したい場合は第 3 引数を省略してミニファイ形式にすることも可能ですが、MyStats では可読性を優先しました。ユーザーがエクスポートした JSON をテキストエディタで開いて内容を確認するユースケースを想定しているためです。

---

## 3 ステップファイルアップロード

JSON レポートが生成できるようになりました。次は、このレポートを Slack 上にファイルとしてアップロードする処理を実装します。

### files.upload の廃止と新しい方式

Slack API には従来 `files.upload` というエンドポイントがありました。1 回の API 呼び出しでファイルをアップロードし、同時にチャンネルに共有できる便利なメソッドでしたが、**2024 年 3 月に非推奨（deprecated）** となり、新規アプリでは使用できなくなっています。

廃止の主な理由はスケーラビリティとセキュリティです。`files.upload` は Slack のサーバーを経由してファイルを受け取る方式でしたが、新しい方式ではクライアントから直接ストレージ（S3）にファイルをアップロードします。これにより、Slack サーバーの負荷を軽減し、より大きなファイルを効率的に扱えるようになりました。

新しいファイルアップロードは以下の 3 つのステップで行います。

| ステップ | API メソッド | 説明 |
|---|---|---|
| 1 | `files.getUploadURLExternal` | 署名付きアップロード URL を取得 |
| 2 | `fetch()` (HTTP POST) | 取得した URL にファイルを直接アップロード |
| 3 | `files.completeUploadExternal` | アップロード完了を Slack に通知し、チャンネルに共有 |

この 3 ステップ方式は、AWS S3 の Pre-signed URL パターンと同じ考え方です。Slack のサーバーはファイルの中身を一切経由せず、アップロード先の URL を発行するだけです。実際のファイル転送はクライアントとストレージの間で直接行われます。

### file_uploader.ts の実装

> 📁 完全なコードは `utils/file_uploader.ts` を参照してください。

3 ステップのアップロード処理をユーティリティ関数としてカプセル化します。

```typescript
// utils/file_uploader.ts — 3 ステップアップロードの要点
export async function uploadFileToSlack(client, userId, filename, content): Promise<void> {
  try {
    const contentBytes = new TextEncoder().encode(content);
    // Step 1: const urlRes = await client.files.getUploadURLExternal({ filename, length: contentBytes.length });
    // Step 2: await fetch(urlRes.upload_url, { method: "POST", body: contentBytes });
    // Step 3: const completeRes = await client.files.completeUploadExternal({ files: [{ id: urlRes.file_id }] });
    // permalink を DM で共有
  } catch (e) {
    // フォールバック: JSON をコードブロックとして DM に送信（3000文字で切り詰め）
  }
}
```

各ステップを詳しく見ていきましょう。

### Step 1: 署名付き URL 取得（getUploadURLExternal）

```typescript
const contentBytes = new TextEncoder().encode(content);

const urlRes = await client.files.getUploadURLExternal({
  filename,
  length: contentBytes.length,
});
```

最初に、JSON 文字列を `TextEncoder` で UTF-8 バイト列に変換します。Slack API の `getUploadURLExternal` にはファイルの **バイト数** を正確に伝える必要があるため、この変換が不可欠です。`content.length` ではなく `contentBytes.length` を使うのは、日本語などのマルチバイト文字を含む場合に文字数とバイト数が異なるためです。

たとえば、「こんにちは」という文字列は `content.length` では 5 ですが、UTF-8 でエンコードすると 15 バイトになります。バイト数が正しくないとアップロードが失敗するため、必ず `TextEncoder` を経由してバイト数を計算してください。

`getUploadURLExternal` が成功すると、レスポンスには以下が含まれます。

| フィールド | 説明 |
|---|---|
| `upload_url` | ファイルをアップロードする署名付き URL |
| `file_id` | Slack が採番したファイル ID（Step 3 で使用） |

署名付き URL には有効期限があります。取得後すぐにアップロードを実行してください。

### Step 2: ファイルアップロード（fetch POST）

```typescript
const putRes = await fetch(urlRes.upload_url, {
  method: "POST",
  body: contentBytes,
});
```

Step 1 で取得した `upload_url` に対して、HTTP POST でファイルのバイト列を送信します。ここで注目すべきは、**Slack API クライアントを使わずに、`fetch` で直接リクエストしている** という点です。

これは意図的な設計です。`upload_url` は Slack のサーバーではなく、背後にあるストレージサービス（S3 互換）を指しています。Slack API のトークン認証は不要で、URL 自体に認証情報が含まれています（署名付き URL のパターン）。そのため、標準の `fetch` API で直接アップロードできます。

Deno ランタイムには `fetch` がグローバルに組み込まれているため、追加のインポートは不要です。

### Step 3: アップロード完了 + permalink 共有

```typescript
const completeRes = await client.files.completeUploadExternal({
  files: [{ id: urlRes.file_id, title: filename }],
});
```

ファイルのアップロードが完了したことを Slack に通知します。**ここで重要なのは、`channel_id` を指定しないことです。** `channel_id` にユーザー ID を渡すとエラーになるため、まずファイルの作成だけを完了させます。

レスポンスに含まれる `permalink`（ファイルの永続リンク）を取得し、`chat.postMessage` でユーザーの DM に共有します。

```typescript
const permalink = completeRes.files?.[0]?.permalink;
if (permalink) {
  await client.chat.postMessage({
    channel: userId,
    text: `📎 レポートファイル: ${permalink}`,
  });
}
```

### フォールバック戦略

アップロードが何らかの理由で失敗した場合に備え、JSON の内容をコードブロックとして DM に直接投稿するフォールバックを用意しています。3000 文字を超える場合は切り詰められますが、レポートが全く届かないよりはるかに良い UX です。

以下のフローチャートは、3 ステップ API（getUploadURLExternal → fetch POST → completeUploadExternal）を順に試行し、いずれかのステップで失敗した場合にコードブロックへフォールバックする流れを示しています。

```mermaid
flowchart TD
    A[Start upload] -->|Step 1| B[files.getUploadURLExternal]
    B -->|Success| C[Step 2: fetch POST to URL]
    B -->|Failure| F[Fallback: send as code block in DM]
    C -->|Success| D[Step 3: files.completeUploadExternal]
    C -->|Failure| F
    D -->|Success| E[Send permalink via DM]
    D -->|Failure| F
    F -->|Over 3000 chars| G[Truncate and send]
    F -->|Under 3000 chars| H[Send full content as code block]
```

### エラーハンドリングの方針

3 ステップアップロード全体を `try-catch` で囲み、いずれかのステップが失敗した場合はフォールバックに移行します。この設計により、ファイルアップロード機能の一時的な障害がレポート配信全体を阻害することを防いでいます。

Step 2 で失敗した場合は、Step 1 からやり直す必要があります。署名付き URL は 1 回限りの使用を前提としているため、再利用はできません。ただし、MyStats の現時点の実装ではリトライ処理は行わず、エラーを上位に伝播させて呼び出し元で対処します。リトライ機構は、第 10 章の非同期ジョブキューの文脈で扱います。

---

## export_data_function の実装

JSON 生成とファイルアップロードのユーティリティが揃いました。これらを組み合わせて、エクスポート処理全体を統括する Custom Function を実装します。

### 関数定義

```typescript
// functions/export_data.ts
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";
import CollectionJobsDatastore from "../datastores/collection_jobs.ts";
import type { ChannelStats } from "../utils/stats_aggregator.ts";
import { buildFileName, buildJsonReport } from "../utils/json_builder.ts";
import { uploadFileToSlack } from "../utils/file_uploader.ts";
import { formatCompletionSummary } from "../utils/message_formatter.ts";
import { JobStatus } from "../types/index.ts";

export const ExportDataFunction = DefineFunction({
  callback_id: "export_data_function",
  title: "データエクスポート",
  source_file: "functions/export_data.ts",
  input_parameters: {
    properties: {
      job_id: { type: Schema.types.string },
    },
    required: ["job_id"],
  },
  output_parameters: {
    properties: {
      success: { type: Schema.types.boolean },
      summary: { type: Schema.types.string },
    },
    required: ["success"],
  },
});
```

入力は `job_id` のみです。ジョブ ID から Datastore を参照して必要な情報をすべて取得するため、呼び出し元は ID を渡すだけで済みます。出力は `success`（成功フラグ）と `summary`（サマリーメッセージ文字列）です。`summary` は後続のステップで通知やログに使うことを想定しています。

### 実装全体

> 📁 完全なコードは `functions/export_data.ts` を参照してください。

```typescript
// functions/export_data.ts — ハンドラの要点（7 ステージ）
export default SlackFunction(ExportDataFunction,
  async ({ inputs, client }) => {
    // 1. collection_jobs Datastore からジョブ情報取得 + JSON.parse(completed_stats)
    // 2. users.info でユーザー表示名取得（real_name ?? name ?? user_id）
    // 3. auth.test() でワークスペース ID 取得
    // 4. buildJsonReport() で JSON 文字列生成
    // 5. uploadFileToSlack() でファイルアップロード → DM 配信
    // 6. formatCompletionSummary() でサマリーメッセージ生成
    // 7. ジョブステータスを JobStatus.COMPLETED に更新
    return { outputs: { success: true, summary: summaryText } };
  },
);
```

### 処理フローの詳細解説

この関数は 7 つのステージで構成されています。

**1. ジョブ情報取得** — `collection_jobs` Datastore からジョブ情報を取得し、`completed_stats` を `JSON.parse` でオブジェクトに復元します。ジョブが見つからない場合は `success: false` を返して処理を中断します。

**2. ユーザー情報取得** — `users.info` API でユーザーの表示名を取得します。Null 合体演算子（`??`）を 2 段階で使い、`real_name` → `name` → `user_id` の順でフォールバックします。`try-catch` で囲んでいるのは、取得失敗してもエクスポート自体は続行すべきだからです。

| フィールド | 説明 | 例 |
|---|---|---|
| `real_name` | プロフィールに設定した表示名 | 渋木 悠平 |
| `name` | ワークスペース内のユーザー名 | shibaki |

**3. JSON 生成** — `buildJsonReport` を呼び出して JSON 文字列を生成します。`workspace_id` は `client.auth.test()` で取得します。

**4. ファイル名生成** — `buildFileName` ヘルパーが `mystats_{userId}_{YYYYMMDD}_{YYYYMMDD}.json` 形式のファイル名を生成します。

**5. ファイルアップロード** — `uploadFileToSlack` の第 2 引数にユーザー ID を渡すことで、DM にファイルを直接投稿します。

**6. 完了サマリーメッセージ** — `message_formatter.ts` の `formatCompletionSummary()` に委譲しています。内部で `calculateTotals()` を使い、チャンネル別の活動バーチャートも生成します。

**7. ジョブステータス更新** — スプレッド構文（`...job`）で既存のフィールドを保持しつつ、`status` を `JobStatus.COMPLETED` に、`updated_at` を現在時刻に更新します。

---

## 動作確認のポイント

エクスポート機能を実装したら、以下の観点で動作を確認しましょう。

### JSON フォーマットの検証

生成された JSON が正しい構造を持っているかを確認します。

1. **構文の妥当性**: JSON ファイルをオンラインバリデーター（[JSONLint](https://jsonlint.com/) など）に貼り付けて、パースエラーがないことを確認する
2. **スキーマの準拠**: `meta`, `summary`, `channels`, `messages` の 4 セクションがすべて存在すること
3. **データ型の正確性**: 数値フィールドが文字列になっていないこと、日付フィールドが ISO 8601 形式であること
4. **整合性**: `summary.total_messages_sent` が `channels` 配列の `messages_sent` の合計と一致すること

特に 4 番目の整合性チェックは重要です。`buildJsonReport` では `reduce` を 2 回呼び出して計算しているため、理論的には一致するはずですが、実際のデータで確認しておくと安心です。

### ファイルの DM 配信確認

ファイルアップロードが正しく動作しているかを確認します。

1. **ファイルの出現**: ユーザーの DM にファイルが表示されること
2. **ファイル名**: `mystats_U012AB3CD_20260228_20260305.json` のような命名規則に従っていること
3. **ダウンロード**: ファイルをクリックしてダウンロードし、内容が正しいことを確認する
4. **文字化け**: 日本語のチャンネル名やメッセージプレビューが文字化けしていないこと（UTF-8 エンコーディング）

### サマリーメッセージの確認

DM に投稿されるテキストメッセージの内容を確認します。

1. **表示**: `*MyStats*` が太字で表示されていること（mrkdwn の適用確認）
2. **数値の一致**: サマリーに表示される各数値が JSON ファイルの `summary` セクションの値と一致すること
3. **期間**: 表示されている期間がジョブの設定と一致すること

### ファイル命名規則の確認

以下のパターンでファイル名が正しく生成されることを確認します。

| ユーザー ID | 期間開始 | 期間終了 | 期待されるファイル名 |
|---|---|---|---|
| `U012AB3CD` | `2026-02-28` | `2026-03-05` | `mystats_U012AB3CD_20260228_20260305.json` |
| `U999ZZ9AA` | `2026-01-01` | `2026-01-31` | `mystats_U999ZZ9AA_20260101_20260131.json` |

---

## まとめ

本章では、MyStats アプリのデータエクスポート機能を実装しました。学んだ内容を振り返ります。

**JSON フォーマット設計**: レポートは `meta`（メタデータ）、`summary`（全体サマリー）、`channels`（チャンネル別内訳）、`messages`（個別メッセージ詳細）の 4 セクションで構成されます。`channels` は `messages_sent` の降順、`messages` は `datetime` の昇順でソートし、ユーザーが直感的に理解できる構造にしました。`app_version` を含めることで、将来のフォーマット変更に対する互換性も確保しています。

**3 ステップファイルアップロード**: 旧来の `files.upload` に代わる新方式として、`getUploadURLExternal`（署名付き URL 取得）、`fetch` POST（ファイル送信）、`completeUploadExternal`（完了通知とチャンネル共有）の 3 ステップを実装しました。署名付き URL パターンにより、Slack サーバーを経由せずにファイルをアップロードできます。

**export_data_function**: `json_builder.ts` と `file_uploader.ts` を組み合わせ、ジョブ ID を受け取るだけで JSON 生成からファイル配信、サマリーメッセージ投稿、ジョブステータス更新までを一貫して実行する Custom Function を実装しました。

ここまでで、MyStats アプリの主要な機能モジュールが出揃いました。チャンネル管理、データ収集、そしてデータエクスポート。しかし、これらのモジュールはまだ独立したパーツにすぎません。

次の第 10 章では、これらのモジュールを **非同期ジョブキュー** で接続し、レートリミットを考慮した安全な処理パイプラインとして統合します。具体的には、Scheduled Trigger で平日朝に起動するジョブプロセッサを実装し、ジョブの **ステータス遷移**（pending → collecting → completed / failed）による状態管理、**cursor によるページネーション**（API の `next_cursor` を Datastore に保存して複数回の実行にまたがるメッセージ取得）、そして **指数バックオフによるレートリミット対策** を組み込みます。本書で最も実装量が多い章ですが、ここで学ぶジョブキューパターンは Slack Platform でバックグラウンド処理が必要なあらゆるアプリに応用できます。
