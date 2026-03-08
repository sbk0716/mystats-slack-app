# 4種類のTriggerを使いこなす

**目的**: Slack Platform が提供する 4 種類の Trigger（Link / Scheduled / Event / Webhook）の特徴と使い分けを理解し、MyStats アプリに必要な Trigger 構成を設計する

---

第 3 章で Link Trigger を使って starter-template を動かし、第 4 章・第 5 章では自作の Trigger を作成しました。しかし Slack Platform の Trigger は Link Trigger だけではありません。本章では 4 種類すべての Trigger を体系的に学び、それぞれの仕組み・設定方法・ユースケースを把握します。

Trigger は Workflow を起動する「きっかけ」です。どれほど優れた Function や Workflow を実装しても、適切な Trigger がなければユーザーに届きません。逆に言えば、Trigger の選択がアプリの UX を大きく左右します。ユーザーが手動で起動するのか、時刻ベースで自動実行するのか、Slack 内のイベントに反応するのか、外部システムから呼び出すのか――この判断が設計の出発点になります。

---

## Triggerの全体像

Slack Platform は以下の 4 種類の Trigger を提供しています。

| 種類 | API 上の名称 | 起動方法 | 代表的なユースケース |
|---|---|---|---|
| **Link（Shortcut）** | `TriggerTypes.Shortcut` | ユーザーがリンクをクリック | 手動操作、メニュー表示、オンデマンド実行 |
| **Scheduled** | `TriggerTypes.Scheduled` | 設定した時刻・間隔で自動実行 | 定期実行、バッチ処理、日次レポート |
| **Event** | `TriggerTypes.Event` | Slack イベント発生時に自動実行 | メッセージ投稿、リアクション追加、チャンネル作成 |
| **Webhook** | `TriggerTypes.Webhook` | 外部からの HTTP リクエスト | CI/CD 連携、外部サービス通知、API 統合 |

4 種類の Trigger はそれぞれ独立した設定構造を持ちますが、共通しているのは「どの Workflow を起動するか」と「Workflow にどの入力を渡すか」を定義するという点です。この共通構造を理解した上で、各 Trigger 固有の設定を学んでいきましょう。

---

## Link Trigger（Shortcut）

Link Trigger は最も基本的で、最も頻繁に使用される Trigger です。作成するとクリック可能な URL が生成され、ユーザーがその URL をチャンネルに貼り付けてクリックすることで Workflow が起動します。API 上は `TriggerTypes.Shortcut` という名前ですが、生成されるのがリンク URL であることから「Link Trigger」と呼ばれています。

### 基本構造

Link Trigger の定義は以下の要素で構成されます。

```typescript
import { Trigger } from "deno-slack-api/types.ts";
import { TriggerContextData, TriggerTypes } from "deno-slack-api/mod.ts";
import { MyWorkflow } from "../workflows/my_workflow.ts";

const trigger: Trigger<typeof MyWorkflow.definition> = {
  type: TriggerTypes.Shortcut,     // Link Trigger を指定
  name: "トリガー名",                // Slack UI に表示される名前
  description: "トリガーの説明",      // 説明文
  workflow: `#/workflows/${MyWorkflow.definition.callback_id}`,  // 起動対象
  inputs: {
    // Workflow の input_parameters に対応する値を設定
  },
};

export default trigger;
```

`Trigger<typeof MyWorkflow.definition>` という型パラメータにより、`inputs` に指定できるプロパティが Workflow の `input_parameters` と型レベルで一致しているかがチェックされます。Workflow に存在しないパラメータを指定するとコンパイルエラーになるため、設定ミスを事前に検出できます。

### TriggerContextData — ランタイム値の注入

Link Trigger が起動されると、Slack は自動的にコンテキスト情報を収集します。`TriggerContextData.Shortcut` を使うことで、これらの値を Workflow の入力に注入できます。

| プロパティ | 型 | 説明 |
|---|---|---|
| `TriggerContextData.Shortcut.interactivity` | `interactivity` | フォーム表示などのインタラクティブ操作に必要なコンテキスト |
| `TriggerContextData.Shortcut.user_id` | `user_id` | Trigger を起動したユーザーの ID |
| `TriggerContextData.Shortcut.channel_id` | `channel_id` | Trigger が起動されたチャンネルの ID |

`interactivity` は特に重要です。Workflow 内で `OpenForm`（フォーム表示）などのインタラクティブなビルトイン Function を使用する場合、この値が Workflow の入力に含まれていないと実行時エラーになります。Link Trigger から起動するフォーム系のワークフローでは、必ず `interactivity` を渡すようにしてください。

`user_id` と `channel_id` はランタイムに動的に決定されます。同じ Trigger リンクを異なるチャンネルに貼り付けても、それぞれのチャンネルと操作ユーザーのコンテキストで正しく動作します。

### MyStats の Link Trigger

MyStats では、チャンネル管理ワークフローを起動するための Link Trigger を定義しています。以下は `triggers/channel_manage_trigger.ts` の完全なコードです。

> 📁 完全なコードは `triggers/channel_manage_trigger.ts` を参照してください。

```typescript
// triggers/channel_manage_trigger.ts — Link Trigger の要点
const trigger: Trigger<typeof ChannelManageWorkflow.definition> = {
  type: TriggerTypes.Shortcut,
  name: "チャンネル管理",
  workflow: `#/workflows/${ChannelManageWorkflow.definition.callback_id}`,
  inputs: {
    interactivity: { value: TriggerContextData.Shortcut.interactivity },
    user_id: { value: TriggerContextData.Shortcut.user_id },
    // channel_id は不要（結果を DM に送るため）
  },
};
```

この Trigger のポイントを整理します。

- `type: TriggerTypes.Shortcut` で Link Trigger であることを宣言しています。
- `workflow` プロパティは `#/workflows/` プレフィックスに `callback_id` を連結する形式です。これは Slack Platform 内部の JSON Schema リファレンス記法に従っています。
- `inputs` では `interactivity` と `user_id` の 2 つを渡しています。`interactivity` はチャンネル管理フォームの表示に必要であり、`user_id` はどのユーザーの設定を操作するかを識別するために使用します。
- `channel_id` は今回の Workflow では使用しないため、渡していません。必要なパラメータだけを選択的に渡すことができます。

### Link Trigger の作成

Trigger の定義ファイルを作成したら、Slack CLI を使って実際に Trigger を作成します。

```bash
slack trigger create --trigger-def triggers/channel_manage_trigger.ts
```

実行すると、対象のワークスペースとアプリの選択を求められます。ローカル開発中は開発用アプリを選択してください。

```
? Select an app A0XXXXXXXXXX your-sandbox E0XXXXXXXX

⚡ Trigger successfully created!

   チャンネル管理 (local) Ft0123456ABC (shortcut)
   Created: 2026-03-07 10:00:00 +09:00 (1 second ago)
   https://slack.com/shortcuts/Ft0123456ABC/xxxxxxxxxxxx
```

作成が成功すると **Link Trigger URL** が表示されます。この URL をチャンネルに貼り付けてクリックすれば、Workflow が起動します。この URL は一度生成されたら変わらないため、ブックマークに保存したり、チャンネルのトピックに設定したりして、ユーザーがアクセスしやすい場所に配置できます。

---

## Scheduled Trigger

Scheduled Trigger は、指定した時刻や間隔で Workflow を自動実行する Trigger です。ユーザーの操作を必要とせず、バックグラウンドで定期的にタスクを処理したい場合に使用します。

### 基本構造

Scheduled Trigger は `schedule` プロパティで実行スケジュールを定義します。

```typescript
import { Trigger } from "deno-slack-api/types.ts";
import { TriggerTypes } from "deno-slack-api/mod.ts";
import { MyWorkflow } from "../workflows/my_workflow.ts";

const trigger: Trigger<typeof MyWorkflow.definition> = {
  type: TriggerTypes.Scheduled,
  name: "定期実行トリガー",
  workflow: `#/workflows/${MyWorkflow.definition.callback_id}`,
  inputs: {},
  schedule: {
    start_time: "2026-03-06T00:00:00Z",   // 開始日時（ISO 8601 形式）
    frequency: { type: "daily" },           // 実行頻度
  },
};

export default trigger;
```

Link Trigger との大きな違いは、`TriggerContextData` が存在しない点です。Scheduled Trigger はユーザーの操作なしに自動実行されるため、`interactivity`、`user_id`、`channel_id` といったコンテキスト情報は提供されません。Workflow に渡す入力は、Trigger 定義内で静的に指定するか、空にする必要があります。

### schedule プロパティ

`schedule` プロパティは以下の要素で構成されます。

| プロパティ | 型 | 説明 |
|---|---|---|
| `start_time` | `string` | スケジュールの開始日時。ISO 8601 形式（例: `"2026-03-06T00:00:00Z"`）で指定する |
| `end_time` | `string`（省略可） | スケジュールの終了日時。省略した場合は無期限に実行される |
| `frequency` | `object` | 実行頻度の設定 |

### 実行頻度（frequency）の種類

`frequency.type` には以下の値を指定できます。

| frequency type | 実行間隔 | 補足 |
|---|---|---|
| `hourly` | 毎時 | 最も短い間隔。`frequency.repeats_every: 1` で 1 時間ごと |
| `daily` | 毎日 | `frequency.repeats_every` で N 日ごとに設定可能 |
| `weekly` | 毎週 | `frequency.on_days` で曜日を指定可能 |
| `monthly` | 毎月 | `frequency.on_days` で日付を指定可能 |
| `once` | 1 回だけ | `start_time` に指定した日時に 1 回だけ実行 |

> **注意**: `every_minute` は公式ドキュメントに記載されている場合がありますが、実際には有効な frequency type ではありません。Trigger 作成時に `invalid_arguments` エラーになります。最短の実行間隔は `hourly` + `repeats_every: 1`（1 時間ごと）です。

`hourly` や `daily` では `repeats_every` プロパティを追加して間隔を調整できます。例えば、2 時間ごとに実行したい場合は以下のようになります。

```typescript
schedule: {
  start_time: "2026-03-06T00:00:00Z",
  frequency: {
    type: "hourly",
    repeats_every: 2,  // 2 時間ごと
  },
},
```

`weekly` では `on_days` で曜日を指定できます。

```typescript
schedule: {
  start_time: "2026-03-06T09:00:00Z",
  frequency: {
    type: "weekly",
    on_days: ["Monday", "Wednesday", "Friday"],  // 月・水・金
  },
},
```

### MyStats の Scheduled Trigger

MyStats では、非同期ジョブ処理ワークフローを平日朝に自動実行するための Scheduled Trigger を使用します。以下は `triggers/job_processor_trigger.ts` のコードです。

> 📁 完全なコードは `triggers/job_processor_trigger.ts` を参照してください。

```typescript
// triggers/job_processor_trigger.ts — Scheduled Trigger の要点
const trigger: Trigger<typeof JobProcessorWorkflow.definition> = {
  type: TriggerTypes.Scheduled,
  name: "MyStats ジョブ処理",
  workflow: `#/workflows/${JobProcessorWorkflow.definition.callback_id}`,
  inputs: {},   // Scheduled Trigger には TriggerContextData がない
  schedule: {
    start_time: "2026-03-09T08:00:00+09:00",
    frequency: {
      type: "weekly",
      on_days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      repeats_every: 1,
    },
  },
};
```

このコードについて、いくつかの重要なポイントがあります。

**この Trigger はまだ作成しません。** Job Processor Workflow の実装は第 10 章で行うため、Trigger の作成もそのタイミングで行います。ここでは Scheduled Trigger の概念と設定方法を理解することが目的です。

**`inputs` が空である点に注目してください。** Scheduled Trigger はユーザーの操作なしに起動するため、`interactivity` は渡せません。Job Processor Workflow は入力パラメータを必要とせず、起動するたびに Datastore からジョブキューを確認し、処理すべきジョブがあれば実行します。

**`start_time` は固定の日時文字列で指定しています。** `+09:00` で JST（日本標準時）を明示し、朝 8:00 に実行されるよう設定しています。`start_time` は過去の日時を指定するとエラーになるため、デプロイ時には未来の日時に更新してください。

**`weekly` + `on_days` で平日のみ実行します。** 月〜金の朝 8:00 に Workflow が起動し、処理すべきジョブがあれば全チャンネルを一括処理します。ジョブキューが空の場合は即座にリターンするよう Function を実装し、不要なリソース消費を防ぐことが重要です。開発・テスト時には、Link Trigger（手動トリガー）を別途作成して即時実行することも可能です。この設計パターンについては第 10 章で詳しく解説します。

### Scheduled Trigger の注意点

Scheduled Trigger を運用する際に注意すべき点をまとめます。

| 注意点 | 説明 |
|---|---|
| `start_time` は未来の日時を指定する | 過去の日時を指定するとエラーになる |
| 停止するには Trigger を削除する | 一時停止の概念はなく、削除して再作成する必要がある |
| ジョブがなくても実行される | `weekly` + `on_days` の場合でも平日は毎日起動する。空振り時は即座に終了する設計が必須 |
| Function のタイムアウトに注意 | デプロイ後の Function は 60 秒でタイムアウトする。処理時間を見積もること |
| 環境ごとに独立 | `slack run` と `slack deploy` の Trigger は別管理。本番用は別途作成が必要 |

---

## Event Trigger

Event Trigger は、Slack 内で発生するイベントに反応して Workflow を自動実行する Trigger です。メッセージの投稿、リアクションの追加、チャンネルの作成といったイベントをきっかけに処理を実行できます。

### 基本構造

```typescript
import { Trigger } from "deno-slack-api/types.ts";
import { TriggerContextData, TriggerTypes } from "deno-slack-api/mod.ts";
import { MyWorkflow } from "../workflows/my_workflow.ts";

const trigger: Trigger<typeof MyWorkflow.definition> = {
  type: TriggerTypes.Event,
  name: "イベントトリガー",
  workflow: `#/workflows/${MyWorkflow.definition.callback_id}`,
  event_type: "slack#/events/message_posted",  // 監視するイベントの種類
  inputs: {
    // イベントデータから値を抽出して渡す
  },
};

export default trigger;
```

### 対応イベントの種類

Event Trigger で監視できる主なイベントを以下に示します。

| event_type | 発生タイミング | 提供されるデータ |
|---|---|---|
| `slack#/events/message_posted` | メッセージが投稿された | `user_id`, `channel_id`, `message_ts`, `text` |
| `slack#/events/reaction_added` | リアクションが追加された | `user_id`, `channel_id`, `message_ts`, `reaction` |
| `slack#/events/channel_created` | チャンネルが作成された | `channel_id`, `channel_name`, `creator_id` |
| `slack#/events/user_joined_channel` | ユーザーがチャンネルに参加した | `user_id`, `channel_id` |
| `slack#/events/message_metadata_posted` | メタデータ付きメッセージが投稿された | `user_id`, `channel_id`, `message_ts`, `metadata` |

各イベントタイプによって、Workflow に渡せるコンテキストデータが異なります。`TriggerContextData.Event` から該当するイベントのデータを取得できます。

### all_resources によるチャンネル指定

Event Trigger ではイベントを監視する対象チャンネルを指定する必要があります。従来は `channel_ids` プロパティで個別のチャンネル ID を列挙する必要がありましたが、SDK v2.10.0 以降では `all_resources: true` を指定することで、アプリが参加しているすべてのチャンネルを監視対象にできます。

```typescript
// 従来の方法：チャンネル ID を個別に指定
const trigger = {
  type: TriggerTypes.Event,
  event_type: "slack#/events/message_posted",
  channel_ids: ["C01ABCDEF", "C02GHIJKL"],
  // ...
};

// v2.10.0 以降：全チャンネルを監視
const trigger = {
  type: TriggerTypes.Event,
  event_type: "slack#/events/message_posted",
  all_resources: true,
  // ...
};
```

`all_resources: true` を使用することで、チャンネルが増えるたびに Trigger を更新する手間が省けます。ただし、監視対象が広がる分、イベント発生頻度が高くなるため、フィルタ条件を適切に設定することが重要です。

### Filter によるイベントの絞り込み

Event Trigger には `filter` プロパティを設定して、特定の条件に合致するイベントだけを処理対象にできます。これは特に **無限ループの防止** において極めて重要です。

例えば、「メッセージが投稿されたら自動返信する」という Bot を作る場合、Bot 自身が投稿した返信メッセージにも Event Trigger が反応し、さらに返信が生成され……という無限ループに陥る危険があります。`filter` を使って Bot 自身のメッセージを除外する必要があります。

```typescript
const trigger: Trigger<typeof MyWorkflow.definition> = {
  type: TriggerTypes.Event,
  name: "メッセージ応答",
  workflow: `#/workflows/${MyWorkflow.definition.callback_id}`,
  event_type: "slack#/events/message_posted",
  all_resources: true,
  filter: {
    version: 1,
    root: {
      operator: "NOT",
      inputs: [{
        statement: "{{data.user_id}} == {{data.app_id}}",
      }],
    },
  },
  inputs: {
    user_id: { value: TriggerContextData.Event.MessagePosted.user_id },
    channel_id: { value: TriggerContextData.Event.MessagePosted.channel_id },
    message_ts: { value: TriggerContextData.Event.MessagePosted.message_ts },
    text: { value: TriggerContextData.Event.MessagePosted.text },
  },
};

export default trigger;
```

`filter` の構造を詳しく見てみましょう。

- `version: 1` はフィルタ構文のバージョンを指定します。現時点では `1` のみサポートされています。
- `root` はフィルタ条件のルートノードです。
- `operator` には `AND`、`OR`、`NOT` を指定できます。
- `inputs` は条件文の配列です。
- `statement` は `{{data.フィールド名}}` 形式で値を参照し、`==`（等しい）や `!=`（等しくない）で比較します。

上記の例では `"{{data.user_id}} == {{data.app_id}}"` という条件を `NOT` で否定しています。つまり「投稿者がアプリ自身でない場合にのみ Trigger を発火する」という意味になり、無限ループを防止できます。

複数条件を組み合わせることも可能です。

```typescript
filter: {
  version: 1,
  root: {
    operator: "AND",
    inputs: [
      {
        // Bot 自身のメッセージを除外
        operator: "NOT",
        inputs: [{
          statement: "{{data.user_id}} == {{data.app_id}}",
        }],
      },
      {
        // 特定の文字列を含むメッセージのみ
        statement: "{{data.text}} CONTAINS 'help'",
      },
    ],
  },
},
```

### Event Trigger のユースケース

MyStats では Event Trigger を使用しませんが、リアクティブな Bot を構築する際に非常に強力なツールです。代表的なユースケースを紹介します。

**自動応答 Bot**: 特定のキーワードを含むメッセージに自動で返信する。新メンバーからの質問に FAQ リンクを自動提示する、といった用途に使えます。

**リアクション集計**: `:+1:` などのリアクションが追加されたメッセージを集計し、週次で人気メッセージランキングを生成する。

**チャンネル管理の自動化**: 新しいチャンネルが作成されたら、自動的にウェルカムメッセージを投稿したり、管理者に通知したりする。

**メッセージアーカイブ**: 特定のチャンネルに投稿されたメッセージを外部ストレージに自動保存する。

Event Trigger を使う際は、イベントの発生頻度を事前に見積もっておくことが重要です。大規模なワークスペースで `message_posted` を全チャンネルで監視すると、大量のイベントが発生し、Function の実行回数が想定以上に増える可能性があります。

---

## Webhook Trigger

Webhook Trigger は、外部の HTTP リクエストによって Workflow を起動する Trigger です。作成すると一意の Webhook URL が生成され、その URL に対して POST リクエストを送ることで Workflow を実行できます。

### 基本構造

```typescript
import { Trigger } from "deno-slack-api/types.ts";
import { TriggerTypes } from "deno-slack-api/mod.ts";
import { MyWorkflow } from "../workflows/my_workflow.ts";

const trigger: Trigger<typeof MyWorkflow.definition> = {
  type: TriggerTypes.Webhook,
  name: "External Webhook",
  workflow: `#/workflows/${MyWorkflow.definition.callback_id}`,
  inputs: {
    data: { value: "{{data}}" },
  },
};

export default trigger;
```

Webhook Trigger を作成すると、以下のような URL が生成されます。

```
https://hooks.slack.com/triggers/T01234ABCDE/1234567890/xxxxxxxxxxxx
```

外部サービスからこの URL に JSON ペイロードを POST すると、Workflow が起動します。

```bash
curl -X POST https://hooks.slack.com/triggers/T01234ABCDE/1234567890/xxxxxxxxxxxx \
  -H "Content-Type: application/json" \
  -d '{"key": "value"}'
```

### ユースケース

Webhook Trigger は外部サービスとの統合に最適です。

**CI/CD 連携**: GitHub Actions や CircleCI のワークフロー完了時に Slack へ通知を送る。PR がマージされたら特定のチャンネルにデプロイ状況を報告する。

**監視アラート**: Datadog や PagerDuty から Webhook を受け取り、アラート内容を整形して Slack に投稿する。

**外部フォーム連携**: Google Forms や Typeform の回答送信時に Slack ワークフローを起動し、回答内容をチャンネルに共有する。

**API 統合**: 独自の Web アプリケーションから Slack ワークフローをプログラマティックに起動する。

### セキュリティ上の考慮

Webhook URL を知っている人は誰でもリクエストを送信できるため、URL の取り扱いには注意が必要です。URL を公開リポジトリにコミットしたり、信頼できない第三者に共有したりしないようにしてください。

MyStats では Webhook Trigger は使用しませんが、外部システムとの連携が必要な場面では非常に有用な選択肢です。

---

## Trigger管理コマンド

Trigger の作成・確認・更新・削除は Slack CLI のコマンドで行います。日常的に使用するコマンドを以下にまとめます。

| コマンド | 説明 |
|---|---|
| `slack trigger create --trigger-def <file>` | Trigger 定義ファイルから新しい Trigger を作成する |
| `slack trigger list` | インストール済みの Trigger 一覧を表示する |
| `slack trigger info --trigger-id <id>` | 指定した Trigger の詳細情報を表示する |
| `slack trigger delete --trigger-id <id>` | 指定した Trigger を削除する |
| `slack trigger update --trigger-id <id> --trigger-def <file>` | 既存の Trigger を更新する |

### trigger create

```bash
slack trigger create --trigger-def triggers/channel_manage_trigger.ts
```

実行するとワークスペースとアプリの選択を求められます。ローカル開発用（`local`）と本番デプロイ用（`deployed`）は別々の環境として管理されるため、対象を正しく選択してください。

### trigger list

```bash
slack trigger list
```

実行すると、現在の環境にインストールされている Trigger の一覧が種類別に表示されます。Shortcut（Link Trigger）の場合は起動用の URL も確認できます。

```
⚡ Listing triggers installed to the app...

📆 Scheduled trigger:

   MyStats ジョブ処理 Ft0XXXXXXXXXX (scheduled)
   Created: 2026-03-07 11:59:17 +09:00 (1 day ago)
   Collaborators:
     your_user @ U0XXXXXXXX
   Can be found and used by:
     everyone in all workspaces in this org granted to this app

🔗 Shortcut triggers:

   チャンネル管理 Ft0XXXXXXXXXX (shortcut)
   Created: 2026-03-07 10:48:21 +09:00 (1 day ago)
   Collaborators:
     your_user @ U0XXXXXXXX
   Can be found and used by:
     everyone in all workspaces in this org granted to this app
   https://slack.com/shortcuts/Ft0XXXXXXXXXX/xxxxxxxxxxxx
```

Shortcut Trigger の URL は `slack trigger create` 時にも表示されますが、後から確認したい場合はこのコマンドが便利です。

### trigger info

```bash
slack trigger info --trigger-id Ft0123456ABC
```

Trigger の詳細情報（設定内容、URL、作成日時など）を確認できます。Link Trigger の URL を忘れてしまった場合にもこのコマンドが役立ちます。

### trigger update

```bash
slack trigger update --trigger-id Ft0123456ABC --trigger-def triggers/channel_manage_trigger.ts
```

Trigger の定義ファイルを変更した後、既存の Trigger を更新するコマンドです。Link Trigger の場合、URL は変わらずに設定内容だけが更新されます。

### trigger delete

```bash
slack trigger delete --trigger-id Ft0123456ABC
```

不要になった Trigger を削除します。削除した Trigger は復元できないため、注意して実行してください。

### 環境の分離に関する重要な注意

Trigger の管理において、最も理解しておくべきことは **環境ごとの分離** です。

`slack run`（ローカル開発）で作成した Trigger と `slack deploy`（本番デプロイ）で作成した Trigger は完全に独立しています。ローカル環境で動作確認済みの Trigger があっても、本番環境には自動的に反映されません。本番デプロイ時には、改めて Trigger を作成する必要があります。

```bash
# ローカル環境用の Trigger
slack trigger create --trigger-def triggers/channel_manage_trigger.ts
# → (local) アプリを選択

# 本番環境用の Trigger（デプロイ後）
slack trigger create --trigger-def triggers/channel_manage_trigger.ts
# → (deployed) アプリを選択
```

また、**アプリを削除しても Trigger は自動的には削除されません**。不要なアプリを削除する際は、先に関連する Trigger を削除することを推奨します。残存した Trigger はエラーを返すだけで害はありませんが、`trigger list` に表示され続けるため管理上紛らわしくなります。

---

## MyStatsのTrigger構成

ここで、MyStats アプリ全体で使用する Trigger の構成を整理しておきましょう。

| Trigger | 種類 | 対象 Workflow | 用途 | 作成タイミング |
|---|---|---|---|---|
| `channel_manage_trigger` | Link（Shortcut） | `channel_manage_workflow` | チャンネル管理（追加・削除・一覧） | 第 5 章で作成済み |
| `collect_trigger` | Link（Shortcut） | `collect_workflow` | データ収集の開始 | 第 8 章で作成 |
| `job_processor_trigger` | Scheduled（平日朝） | `job_processor_workflow` | 非同期ジョブの定期処理 | 第 10 章で作成 |

MyStats が使用するのは **Link Trigger** と **Scheduled Trigger** の 2 種類です。

**Link Trigger** は、ユーザーがアプリを操作する際のエントリーポイントです。Slack Workflow では動的な条件分岐ができないため、MyStats ではチャンネル管理用と データ収集用の **2 つの Link Trigger** を用意しています。ユーザーはそれぞれの Trigger リンクをクリックすることで、目的の操作に直接アクセスできます。

**Scheduled Trigger** は、バックグラウンドでのジョブ処理を担当します。MyStats はメッセージ収集を非同期ジョブとして実行するため、毎時起動する Scheduled Trigger で未処理のジョブをチェックし、存在すれば処理を実行します。この仕組みにより、ユーザーは収集リクエストを送信した後、結果を待たずに他の作業に戻れます。テスト時には手動トリガー（Link Trigger）を併用することで、1 時間待たずに即時実行できます。

Event Trigger と Webhook Trigger は MyStats では使用しませんが、それぞれの特性を理解しておくことで、将来的にアプリを拡張する際の選択肢が広がります。例えば、特定チャンネルへのメッセージ投稿をリアルタイムで集計したい場合は Event Trigger が、外部の BI ツールから Slack ワークフローを起動したい場合は Webhook Trigger が適しています。

---

## まとめ

本章では、Slack Platform が提供する 4 種類の Trigger を体系的に学びました。

**Link Trigger（Shortcut）** は、ユーザーがリンクをクリックすることで Workflow を起動します。`TriggerContextData.Shortcut` からインタラクティビティ、ユーザー ID、チャンネル ID を取得でき、フォーム表示を含む対話的なワークフローの起点として最も汎用的です。

**Scheduled Trigger** は、設定したスケジュールで Workflow を自動実行します。`hourly` から `monthly` まで柔軟な頻度設定が可能で、定期処理やバッチ処理に適しています。ユーザーコンテキストが存在しないため、入力パラメータの設計に注意が必要です。

**Event Trigger** は、Slack 内のイベント（メッセージ投稿、リアクション追加など）に反応して Workflow を起動します。`filter` による条件絞り込みと `all_resources` による全チャンネル監視が可能で、リアクティブな Bot の構築に不可欠です。無限ループの防止には `filter` の適切な設定が重要です。

**Webhook Trigger** は、外部からの HTTP リクエストで Workflow を起動します。CI/CD パイプラインや外部サービスとの統合に適しており、Slack をハブとした自動化の幅を大きく広げます。

MyStats では Link Trigger と Scheduled Trigger の 2 種類を使用します。Link Trigger はユーザーの手動操作によるチャンネル管理・データ収集の起動に、Scheduled Trigger はバックグラウンドでのジョブ処理に、それぞれ適した役割を担います。最終的な MyStats のトリガー構成は以下の 4 つです。

| トリガー | タイプ | 起動するワークフロー | 用途 |
|---|---|---|---|
| `channel_manage_trigger` | Shortcut (Link) | `channel_manage_workflow` | チャンネル管理フォームを表示 |
| `collect_trigger` | Shortcut (Link) | `collect_workflow` | データ収集設定フォームを表示 |
| `job_processor_trigger` | Scheduled | `job_processor_workflow` | 平日定期実行でジョブを処理 |
| `job_processor_manual_trigger` | Shortcut (Link) | `job_processor_workflow` | E2E テスト用の手動実行 |

次章では、Datastore を使ったデータの永続化について学びます。ウォッチチャンネルの設定情報やジョブキューのデータを保存する仕組みを実装していきましょう。
