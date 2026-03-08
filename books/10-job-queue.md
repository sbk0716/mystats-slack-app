# Scheduled Triggerで非同期ジョブ処理

**目的**: レートリミットの制約を考慮しつつ、Scheduled Trigger による定期実行型のジョブキューを設計・実装し、複数チャンネルのデータ収集を完全に自動化する

---

前章までで、メッセージ収集のロジック（第 8 章）とデータエクスポートのパイプライン（第 9 章）が揃いました。しかし、ここで一つの根本的な問題が残っています。**収集とエクスポートを一気に実行することができない** という問題です。

ユーザーが 5 つのチャンネルを登録し、各チャンネルに 100 件のメッセージがあるとします。`conversations.history` API は 1 回あたり最大 15 件までしか取得できないため、1 チャンネルあたり 7 回の API コールが必要です。5 チャンネルで合計 35 回。レートリミットが 1 回/分なので、最低でも 35 分かかります。一方、Function のタイムアウトは 60 秒です。

この「数十分かかる処理」を安全に実行するのが、本章で実装する **ジョブキューアーキテクチャ** です。Scheduled Trigger で平日朝に自動起動し、1 回の実行で全チャンネルの収集を一括処理します。API コール間に待機を入れてレートリミットに対応し、レートリミットエラー時は指数バックオフでリトライします。テスト時には手動トリガーで即時実行することも可能です。

---

## なぜ非同期処理が必要か

まず、MyStats が直面する 2 つの制約を改めて整理します。

### 制約 1: conversations.history のレートリミット

2026 年 3 月 3 日から、非 Marketplace アプリの `conversations.history` には厳しいレートリミットが適用されています。

| 項目 | 値 |
|---|---|
| リクエスト頻度 | **1 回/分** |
| 1 回あたりの取得件数 | **最大 15 件** |
| 適用条件 | 非 Marketplace アプリ（Sandbox 含む） |

つまり、100 件のメッセージがあるチャンネルからデータを取得するには最低 7 分かかります。

### 制約 2: Function のタイムアウト

Slack Platform の Custom Function は、deployed 環境で **60 秒** のタイムアウトがあります。`slack run`（開発モード）ではローカル実行のため制限は緩いですが、本番環境では 60 秒を超えると Function が強制終了されます。

### 同期処理では解決できない

この 2 つの制約が組み合わさると、「1 つの Function 内でループして全データを取る」というアプローチは不可能です。

```
❌ 同期処理アプローチ（動かない）

collect_function:
  for each channel in channels:
    while has_more:
      await conversations.history(...)  // 1回/分の制限
      await sleep(60000)                // 60秒待つ → タイムアウト！
```

仮に `sleep` で待てたとしても、2 回目の API コールを待つ前に Function がタイムアウトします。

---

## ジョブキューアーキテクチャの全体像

解決策は、**ジョブをキューに登録し、定期実行で一括処理する** ことです。ユーザーが収集を開始するとジョブレコードが Datastore に作成され、Scheduled Trigger で起動されるジョブプロセッサが全チャンネルの全ページをループで処理します。

以下の図は、ジョブキューアーキテクチャの全体像を示しています。ユーザーが Link Trigger で収集を開始すると、collect_workflow がジョブレコードを Datastore に作成します。その後、Scheduled Trigger が平日朝に job_processor_workflow を起動し、process_job_step_function が未処理ジョブを取得して全チャンネルのデータを一括収集します。

```mermaid
flowchart TD
    U[User] -->|Click Link Trigger| CW[collect_workflow]
    CW -->|Create job record| DS[collection_jobs Datastore]
    ST[Scheduled Trigger] -->|Weekday morning| JW[job_processor_workflow]
    JW -->|Execute| PJ[process_job_step_function]
    PJ -->|Query pending/collecting| DS
    PJ -->|conversations.history| API[Slack API]
    PJ -->|Upload report + DM| API
    PJ -->|Update status| DS
```

### シーケンス図

処理の流れを時系列で見てみましょう。

以下のシーケンス図は、ユーザーが収集を開始してからレポートが届くまでの時系列フローを示しています。ジョブ作成は即座に完了してユーザーにレスポンスが返り、実際のデータ収集は Scheduled Trigger による定期実行でバックグラウンド処理されます。

```mermaid
sequenceDiagram
    autonumber
    actor User as User
    participant CW as collect_workflow
    participant DS as Datastore
    participant ST as Scheduled Trigger
    participant PJ as process_job_step
    participant API as Slack API

    User->>CW: Start collection
    CW->>DS: Create job (status=pending)
    CW-->>User: Accepted

    Note over ST: Next weekday morning
    ST->>PJ: Trigger execution
    PJ->>DS: Query pending/collecting jobs
    DS-->>PJ: Return job

    loop Each channel
        PJ->>API: conversations.history (15 msgs)
        API-->>PJ: Return messages
        PJ->>PJ: Extract & accumulate stats
        PJ->>DS: Save progress
        PJ->>User: Post progress update
    end

    PJ->>PJ: Generate JSON report
    PJ->>API: Upload file
    PJ->>User: Send completion summary
    PJ->>DS: Update status=completed
```

ポイントは、**ユーザーへのレスポンスは即座に返る** ことです。ジョブを Datastore に登録した時点で Workflow は完了し、ユーザーに「収集を開始しました」という通知が届きます。実際のデータ収集は完全にバックグラウンドで進行します。

---

## collection_jobs テーブルの設計

ジョブキューの中核となるのが `collection_jobs` テーブルです。第 7 章で Datastore の基本を学びましたが、ここではより複雑な状態管理に使用します。

### スキーマ

> 📁 完全なコードは `datastores/collection_jobs.ts` を参照してください。

第 8 章でプレビューしたスキーマの完全版です。状態管理（`status`, `current_channel_index`, `current_cursor`）、データ蓄積（`partial_stats`, `completed_stats`）、UX（`progress_ts`, `error_message`）の 3 カテゴリのフィールドで構成されています。

### ステータス遷移

ジョブは 4 つのステータスを持ち、一方向に遷移します。

以下の状態遷移図は、collection_jobs テーブルの `status` フィールドが取り得る 4 つの値とその遷移を示しています。正常系では pending → collecting → completed と一方向に進み、異常時は collecting から failed に遷移します。24 時間タイムアウトの場合も failed に遷移します。

```mermaid
stateDiagram-v2
    [*] --> pending: Job created
    pending --> collecting: ProcessJobStep picks up
    collecting --> completed: All channels done + report uploaded
    pending --> failed: 24h timeout
    collecting --> failed: API error / timeout
```

| ステータス | 意味 | 遷移条件 |
|---|---|---|
| `pending` | ジョブ作成直後 | `start_collection_function` がジョブ作成 |
| `collecting` | データ収集中 | Scheduled Trigger が検出して処理開始 |
| `completed` | 正常完了 | 全チャンネル収集完了 → レポート生成・アップロード成功 |
| `failed` | 異常終了 | リカバリ不能エラーまたは 24 時間超過 |

### フィールドの使い方

いくつかのフィールドは使い方にコツがあります。

**`channel_ids`** — Datastore には配列型がありますが、ここでは JSON 文字列として保存します。`["C012AB3CD", "C034EF5GH"]` のような形式です。`current_channel_index` と組み合わせて「今どのチャンネルを処理中か」を表現します。

**`current_cursor`** — `conversations.history` の `response_metadata.next_cursor` を保存します。空文字は「新規開始（先頭から取得）」を意味します。cursor がなくなった時点でそのチャンネルの処理が完了したことになります。

**`partial_stats`** — 現在処理中のチャンネルの途中集計データです。ページをまたいで累積加算されます。チャンネル完了時に `completed_stats` 配列に追加され、`partial_stats` はリセットされます。

**`progress_ts`** — 収集開始時に投稿した進捗メッセージの `ts`（タイムスタンプ）です。進捗通知は `chat.postMessage` で新規メッセージとして投稿します（`chat.update` はユーザー ID ではなく DM チャンネル ID が必要なため、シンプルな `postMessage` を採用しています）。

---

## process_job_step_function の実装

いよいよ本章の中核、ジョブステップ処理の実装です。この Function は Scheduled Trigger から平日朝に呼び出され、1 回の実行で全チャンネルの全ページを一括処理します。

### 処理フロー

以下のフローチャートは、process_job_step_function の 1 回の実行における処理全体を詳細に示しています。ジョブの検索 → タイムアウト判定 → チャンネルごとのメッセージ収集ループ → ページネーション → エラーハンドリング → レポート生成までの全分岐を網羅しています。

```mermaid
flowchart TD
    A[ProcessJobStep invoked] -->|Query Datastore| B{Pending/Collecting job exists?}
    B -->|No| C[Return processed=false]
    B -->|Yes| D{Over 24 hours?}
    D -->|Yes| E[Set FAILED + timeout notification]
    D -->|No| F{Status = pending?}
    F -->|Yes| G[Update to COLLECTING]
    F -->|No| H[Start channel loop]
    G --> H

    H --> I[callHistoryWithRetry]
    I -->|Success| J[Extract & accumulate stats]
    I -->|channel_not_found / not_in_channel / is_archived| K[Skip this channel]
    I -->|Other error incl. ratelimited after retries| M[Set FAILED + error notification]

    J --> N{Next page exists?}
    N -->|Yes: cursor present| O[Wait 1s then fetch next page]
    O --> I
    N -->|No| P[Channel complete]
    K --> P

    P --> Q{All channels processed?}
    Q -->|No| R[Save progress + notify user]
    R --> H
    Q -->|Yes| S[Generate report + upload + notify]
    S --> T[Update to COMPLETED]
```

### 設計上のポイント

**1 回の呼び出しで全チャンネルを処理**: ProcessJobStepFunction は 1 回の呼び出しで対象ジョブの全チャンネルを処理します。各チャンネルの処理完了時に Datastore に途中経過を保存するため、途中で失敗しても次回の呼び出しで `current_channel_index` から再開できます。

**途中経過の保存**: 各チャンネルの処理完了後に以下を Datastore に保存します。
- `current_channel_index`: 次に処理するチャンネルのインデックス
- `completed_stats`: 処理完了したチャンネルの統計配列
- `partial_stats`: 処理中チャンネルの途中統計

**タイムアウト管理**: ジョブ作成から 24 時間を超えた場合、自動的に FAILED にしてユーザーに通知します。これにより、何らかの原因で完了しないジョブが永久に残ることを防ぎます。

### Function 定義

```typescript
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";

export const ProcessJobStepFunction = DefineFunction({
  callback_id: "process_job_step_function",
  title: "ジョブステップ処理",
  source_file: "functions/process_job_step.ts",
  input_parameters: {
    properties: {},
    required: [],
  },
  output_parameters: {
    properties: {
      processed: { type: Schema.types.boolean },
    },
    required: ["processed"],
  },
});
```

入力パラメータが空であることに注目してください。この Function は「自分で Datastore からジョブを探しに行く」設計です。Scheduled Trigger はただ毎時起動するだけで、どのジョブを処理するかは Function 自身が判断します。

> **Note**: コード中の `JobStatus.PENDING`、`JobStatus.COLLECTING` などは `types/index.ts` で定義した定数オブジェクトです。`SlackErrorCode.CHANNEL_NOT_FOUND` なども同様に `types/errors.ts` で定義しています。マジック文字列を定数化することで、タイプミスをコンパイル時に検出できます。

### 完全な実装

> 📁 完全なコードは `functions/process_job_step.ts` を参照してください。

実装では `DefineFunction` による定義と `SlackFunction` によるハンドラを同一ファイルに配置します。第 8 章で作成した `stats_aggregator.ts` のユーティリティ関数と `period_resolver.ts` のタイムスタンプ変換を活用します。

```typescript
// functions/process_job_step.ts — 9 ステップの処理概要
const HISTORY_LIMIT = 15;
const JOB_TIMEOUT_HOURS = 24;

export default SlackFunction(ProcessJobStepFunction,
  async ({ client }) => {
    // Step 1: pending/collecting のジョブを query で 1 件取得
    // Step 2: 24 時間超過チェック → 超過なら FAILED にして通知
    // Step 3: status=pending なら collecting に更新
    // Step 4: channelIds[current_channel_index] のチャンネル情報を取得
    // Step 5: callHistoryWithRetry で conversations.history を呼ぶ（指数バックオフ付き）
    // Step 6: レスポンスから extractStatsFromMessages で stats に累積
    // Step 7: next_cursor があれば sleep(1s) して次ページへループ継続
    // Step 8: チャンネル完了 → completed_stats に追加、次のチャンネルへ
    // Step 9: 全チャンネル完了 → finishAllChannels() でレポート生成・アップロード・通知
    return { outputs: { processed: true } };
  },
);
```

### ヘルパー関数

メインの Function から呼び出すヘルパー関数は以下の 6 つです。

| 関数 | 役割 |
|---|---|
| `callHistoryWithRetry()` | `conversations.history` をレートリミット対応で呼び出す。指数バックオフで最大 3 回リトライ |
| `updateJob()` | ジョブレコードを Datastore に更新する。既存データに `updates` をマージして put |
| `notifyUser()` | ユーザーに DM でメッセージを送信する |
| `updateProgress()` | 各チャンネルの処理状況をフォーマットしてユーザーに進捗通知 |
| `resolveChannelName()` | チャンネル ID から `conversations.info` で名前を取得。失敗時は ID をフォールバック |
| `finishAllChannels()` | 全チャンネル完了時の仕上げ処理。JSON レポート生成 → ファイルアップロード → 完了通知 → ステータスを COMPLETED に更新 |

---

## エクスポート処理の呼び出し

全チャンネルの収集が完了すると、`process_job_step_function` 内の `finishAllChannels()` ヘルパーがエクスポート処理を実行します。第 9 章で実装した JSON 生成とファイルアップロードのロジック（`buildJsonReport` + `uploadFileToSlack`）を使い、completedStats から JSON レポートを生成 → 3 ステップアップロード → permalink を DM で共有 → サマリーメッセージを投稿 → ステータスを COMPLETED に更新、という流れです。

---

## job_processor_workflow の実装

`process_job_step_function` を Scheduled Trigger から呼び出すための Workflow を定義します。

> 📁 完全なコードは `workflows/job_processor_workflow.ts` を参照してください。

この Workflow は非常にシンプルです。入力パラメータはなく、`ProcessJobStepFunction` を 1 ステップ実行するだけです。Scheduled Trigger が平日朝にこの Workflow を起動し、Function が自律的にジョブを探して全チャンネルを一括処理します。

---

## Scheduled Trigger の設定

### Trigger 定義ファイル

> 📁 完全なコードは `triggers/job_processor_trigger.ts` を参照してください。

第 6 章で解説した Scheduled Trigger の設定と同じ構造です。`weekly` + `on_days` で平日朝 8:00（JST）に起動し、`inputs` は空です。

### CLI での作成

Trigger 定義ファイルを作成したら、CLI でデプロイします。

```bash
# Scheduled Trigger を作成
slack trigger create --trigger-def triggers/job_processor_trigger.ts
```

`slack run` の開発モードでも Scheduled Trigger は動作します。ただし、次の平日朝を待つのはテスト時には非効率です。**手動トリガー（Link Trigger）** を別途作成しておくと、ショートカットから即時実行できて便利です。

> 📁 完全なコードは `triggers/job_processor_manual_trigger.ts` を参照してください。

`TriggerTypes.Shortcut` で Link Trigger として定義し、`inputs` は空です。Scheduled Trigger と同じ Workflow を起動するため、手動で即時テストできます。

不要になった Trigger は削除しましょう。

```bash
# Trigger 一覧を確認
slack trigger list

# 不要になった Trigger を削除
slack trigger delete --trigger-id Ft0123456789
```

### 注意: Scheduled Trigger の常時起動コスト

Scheduled Trigger は **ジョブがなくても平日朝に起動** されます。`process_job_step_function` は pending/collecting のジョブがなければ即座に `processed: false` で終了しますが、Workflow の起動コストはかかります。

平日のみの起動なので 1 週間あたり 5 回と非常に少なく、Sandbox 環境のクォータにも十分な余裕があります。ただし、開発中に不要になった Scheduled Trigger は削除することを推奨します。本番運用での対策は第 11 章で扱います。

---

## ページネーション管理の詳細

ジョブキューの中でも特に重要なのが、ページネーション（cursor）の管理です。ここを間違えるとデータの欠損や無限ループが発生します。

### cursor のライフサイクル

cursor はチャンネルごとに独立しています。各チャンネルの処理開始時に空文字（先頭から取得）にリセットされ、ページが残っている間は next_cursor の値を保持します。next_cursor が空になった時点でそのチャンネルの全メッセージを取得済みとなり、次のチャンネルに移ります。

```
Channel A processing starts
  current_cursor = ""           <-- Start from beginning
  |
  |-- conversations.history (no cursor)
  |   -> 15 msgs, next_cursor = "abc123"
  |   current_cursor = "abc123"
  |
  |-- conversations.history (cursor = "abc123")
  |   -> 15 msgs, next_cursor = "def456"
  |   current_cursor = "def456"
  |
  |-- conversations.history (cursor = "def456")
  |   -> 8 msgs, next_cursor = ""    <-- Page end
  |   current_cursor = ""
  |   current_channel_index += 1     <-- Move to next channel
  |
Channel B processing starts
  current_cursor = ""           <-- Start from beginning again
  ...
```

### 重要なポイント

**cursor の空文字チェック**: `conversations.history` のレスポンスで `response_metadata.next_cursor` が空文字列 `""` または存在しない場合、そのチャンネルの全メッセージを取得済みです。実装では以下のように判定します。

```typescript
const nextCursor =
  historyResponse.response_metadata?.next_cursor ?? "";

if (nextCursor) {
  // まだページが残っている
} else {
  // このチャンネルの処理が完了
}
```

**cursor の一貫性**: cursor は `conversations.history` の結果と 1 対 1 で紐づいています。同じ cursor で 2 回呼ぶと同じ結果が返ります（冪等性）。つまり、Datastore への保存に失敗して cursor が更新されなかった場合でも、次回の実行で同じページを再取得するだけで、データの整合性は保たれます。

---

## エラーハンドリングと回復

非同期ジョブ処理では、エラーが発生しても「次の実行で回復できる」設計が重要です。

### スキップ可能なエラー

以下のエラーが発生したチャンネルはスキップして次のチャンネルに進みます。ジョブ全体は失敗しません。

| エラーコード | 意味 | 対応 |
|---|---|---|
| `channel_not_found` | チャンネルが削除されている | スキップ |
| `not_in_channel` | Bot がチャンネルに未参加 | スキップ |
| `is_archived` | チャンネルがアーカイブ済み | スキップ |

### 全エラーの種類と対処

| エラー | 原因 | 対処 |
|---|---|---|
| `ratelimited` | API レートリミット超過 | 指数バックオフで最大 3 回リトライ。全失敗なら FAILED |
| `channel_not_found` | チャンネルが削除された | そのチャンネルをスキップして次へ |
| `not_in_channel` | Bot がチャンネルに参加していない | そのチャンネルをスキップして次へ |
| `is_archived` | チャンネルがアーカイブ済み | そのチャンネルをスキップして次へ |
| Datastore エラー | 一時的なサーバーエラー | 次の Trigger 起動で自然にリトライ |
| 24 時間超過 | ジョブが長期間完了しない | `failed` にしてユーザーに通知 |
| アップロードエラー | ファイルアップロード失敗 | `failed` にしてユーザーに通知 |

### レートリミットへの対処

レートリミットエラー（HTTP 429）が発生した場合は、`callHistoryWithRetry()` ヘルパーが **指数バックオフ** で自動リトライします。

```typescript
async function callHistoryWithRetry(client, params, maxRetries = RATE_LIMIT_MAX_RETRIES) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const resp = await client.conversations.history(params);
    if (resp.ok || resp.error !== SlackErrorCode.RATELIMITED) return resp;
    // 指数バックオフで待機（1秒, 2秒, 4秒, ...）
    await sleep(API_WAIT_MS * Math.pow(2, attempt));
  }
  return { ok: false, error: SlackErrorCode.RATELIMITED };
}
```

1 回目は 1 秒、2 回目は 2 秒、3 回目は 4 秒待機し、3 回を超えてもレートリミットが解消しなければ、そのエラーがメインハンドラに返されます。メインハンドラではスキップ可能なエラー以外は致命的エラーとして扱い、ジョブを FAILED にします。

通常の運用では、API コール間に 1 秒の待機（`API_WAIT_MS`）を入れているため、レートリミットに抵触する可能性は低いです。手動トリガーで短時間に連続実行する場合のみ注意が必要です。

### レートリミット対策の定数

実装で使用しているレートリミット関連の定数をまとめます。

| 定数 | 値 | 説明 |
|---|---|---|
| `API_WAIT_MS` | 1000 (1秒) | API 呼び出し間の待機時間 |
| `HISTORY_LIMIT` | 15 | 1 回の conversations.history で取得する件数 |
| `RATE_LIMIT_MAX_RETRIES` | 3 | レートリミットエラー時の最大リトライ回数 |
| `JOB_TIMEOUT_HOURS` | 24 | ジョブのタイムアウト時間（時間） |

`callHistoryWithRetry()` がレートリミットエラー（HTTP 429）発生時に **指数バックオフ** でリトライします。1 回目は 1 秒、2 回目は 2 秒、3 回目は 4 秒待機し、3 回を超えたらエラーを返し、メインハンドラがジョブを FAILED にします。

### 24 時間タイムアウト

ジョブが何らかの理由で完了しない場合（例: すべてのチャンネルが `not_in_channel` でスキップされ続ける）、Scheduled Trigger が永遠にポーリングし続けることになります。これを防ぐために、24 時間の上限を設けています。

```typescript
const hoursDiff =
  (now.getTime() - createdAt.getTime()) / (1000 * 60 * 60);

if (hoursDiff > JOB_TIMEOUT_HOURS) {
  await updateJob(client, job, {
    status: JobStatus.FAILED,
    error_message: "タイムアウト（24時間超過）",
    updated_at: now.toISOString(),
  });
  await notifyUser(client, job.user_id, job.progress_ts, formatTimeoutError());
  return { outputs: { processed: true } };
}
```

---

## 所要時間の見積もり

ユーザーが収集を開始する前に、おおよその所要時間を提示すると親切です。

### 所要時間の目安

1 回の実行で全チャンネルの全ページを一括処理するため、所要時間は API コール数に比例します。API コール間に 1 秒の待機を入れているため、おおよそ以下の時間がかかります。

| チャンネル活発度 | 週間メッセージ数 | API コール数/ch | 3ch の場合 | 5ch の場合 |
|---|---|---|---|---|
| 静か | 5〜30 件 | 1〜2 回 | 約 5 秒 | 約 10 秒 |
| 普通 | 30〜100 件 | 2〜7 回 | 約 20 秒 | 約 35 秒 |
| 活発 | 100〜300 件 | 7〜20 回 | 約 60 秒 | 約 100 秒 |

> **手動トリガーの活用**: Scheduled Trigger は平日朝の自動実行ですが、急ぎの場合は手動トリガー（Link Trigger）で即時実行できます。

`estimateTime()` ヘルパーが `channelCount * days`（1 チャンネルあたり日数分の API コール）で概算し、結果を「約1時間」「約3時間」「約6時間」「6時間以上」のいずれかで進捗メッセージに表示します。`start_collection_function` 内で呼び出します。

---

## テストとデバッグ

### 開発モードでのテスト手順

1. **Scheduled Trigger を作成する**

```bash
slack trigger create --trigger-def triggers/job_processor_trigger.ts
```

2. **ウォッチチャンネルを登録する**（第 7 章で実装済み）

3. **収集を開始する**（Link Trigger をクリック）

4. **Datastore を確認する**

```bash
# ジョブの状態を確認
slack datastore query '{"datastore": "collection_jobs"}'
```

5. **ログを確認する**

`slack run` のターミナル出力にログが表示されます。`console.log` を適宜追加して、各ステップの実行状況を確認しましょう。

### よくある問題と対処

**ジョブが pending のまま進まない**
→ Scheduled Trigger が作成されているか確認。`slack trigger list` で確認できます。

**ジョブが collecting のまま止まっている**
→ `conversations.history` のレスポンスを確認。Bot がチャンネルに参加しているか、適切なスコープがあるか確認してください。

**partial_stats が空のまま**
→ 対象期間内にメッセージが存在しない可能性があります。`oldest` / `latest` パラメータの値を確認してください。

**Datastore のクリーンアップ**

テスト中に溜まったジョブは手動で削除できます。

```bash
# ジョブを削除
slack datastore delete '{"datastore": "collection_jobs", "id": "ジョブID"}'
```

---

## まとめ

本章では、Slack Platform の制約（レートリミット + Function タイムアウト）を克服するためのジョブキューアーキテクチャを実装しました。

**学んだこと**:
- Scheduled Trigger による平日朝の定期実行（手動トリガーでの即時実行も可能）
- Datastore をジョブキューとして活用するパターン
- ステータス遷移による非同期処理の状態管理
- cursor によるページネーション管理
- エラーハンドリングと自動回復の設計
- 収集所要時間の見積もり

このパターンは MyStats に限らず、「時間がかかる処理を分割して実行する」あらゆるシナリオで応用できます。外部 API のバッチ処理、大量データのマイグレーション、定期的なレポート生成など、Slack Platform でバックグラウンド処理が必要になったときは、このジョブキューパターンを思い出してください。

次章では、ここまで開発してきた MyStats アプリを本番環境にデプロイし、運用可能な状態に仕上げます。`slack deploy` コマンドによる本番デプロイ、本番環境用の Link Trigger・Scheduled Trigger の再作成、GitHub Actions を使った CI/CD パイプラインの構築（フォーマット・リント・型検査・テスト → 自動デプロイ）、サービストークンの安全な管理、そして `slack activity` によるログ監視やデータクリーンアップなど、プロダクション運用に必要な知識を一通りカバーします。
