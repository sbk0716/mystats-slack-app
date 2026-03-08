# Custom Functionの基礎

**目的**: 自分で Custom Function・Workflow・Trigger を作成し、`DefineFunction` のスキーマ定義から型システム、エラーハンドリング、テストまで Custom Function 開発のフルサイクルを習得する

前章では starter-template の Sample Workflow をそのまま動かし、Function → Workflow → Trigger の 3 層パイプラインを体験しました。本章ではいよいよ自分でコードを書き始めます。まず簡単な挨拶関数で Custom Function・Workflow・Trigger の作り方を学び、その後 `DefineFunction` のスキーマ定義、パラメータの型システム、エラーハンドリングの 2 つのパターン、テストの書き方を順番に掘り下げていきます。

最終的には、MyStats の実用機能である「ウォッチチャンネル管理」関数の骨格を完成させます。Datastore（永続化層）との統合は第 7 章で行うため、本章ではスタブ実装にとどめますが、関数の設計・入出力定義・エラー処理・テストという Custom Function 開発のフルサイクルを体験できます。

---

## 最初の Custom Function を作る

starter-template のサンプルコードを読んで 3 層パターンを理解したところで、自分の手で Custom Function を作成してみましょう。まずは動作確認用のシンプルな挨拶関数を作ります。

### Function の実装

`functions/greeting.ts` を新規作成し、以下のコードを記述します。

> 📁 完全なコードは `functions/greeting.ts` を参照してください。

```typescript
// functions/greeting.ts — スキーマ定義 + ハンドラの基本構造
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";

export const GreetingFunction = DefineFunction({
  callback_id: "greeting_function",
  title: "Greeting",
  source_file: "functions/greeting.ts",
  input_parameters: {
    properties: {
      user_id: { type: Schema.slack.types.user_id },  // Slack 固有型
    },
    required: ["user_id"],
  },
  output_parameters: {
    properties: {
      greeting: { type: Schema.types.string },  // 基本型
    },
    required: ["greeting"],
  },
});

export default SlackFunction(
  GreetingFunction,
  ({ inputs }) => {
    const greeting = `こんにちは <@${inputs.user_id}> さん！MyStats へようこそ`;
    return { outputs: { greeting } };
  },
);
```

ファイルの構造は **DefineFunction**（スキーマ定義）+ **SlackFunction**（実装本体）の 2 パートに分かれています。

- **DefineFunction** — 関数の「型」を宣言する部分です。`callback_id` でユニーク識別子を設定し、`input_parameters` / `output_parameters` で入出力の JSON Schema を定義します
- **SlackFunction** — `DefineFunction` で定義したスキーマに紐づく実装です。ハンドラの引数 `{ inputs }` は `input_parameters` から TypeScript の型が自動推論され、`inputs.user_id` は `string` 型として認識されます。この型安全性は Slack Platform（Deno SDK）の大きな強みです

戻り値は `{ outputs: { ... } }` の形式で、`output_parameters` に定義したプロパティを含めます。エラーの場合は `{ error: "エラーメッセージ" }` を返すことも可能です。

### Workflow の作成

Custom Function 単体では Slack 上から実行できません。Workflow に組み込むことで Trigger から起動可能になります。`workflows/greeting_workflow.ts` を新規作成します。

> 📁 完全なコードは `workflows/greeting_workflow.ts` を参照してください。

```typescript
// workflows/greeting_workflow.ts — addStep によるデータフロー
export const GreetingWorkflow = DefineWorkflow({
  callback_id: "greeting_workflow",
  title: "Greeting Workflow",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      channel_id: { type: Schema.slack.types.channel_id },
      user_id: { type: Schema.slack.types.user_id },
    },
    required: ["interactivity", "user_id"],
  },
});

// Step 1 の出力を Step 2 の入力に渡す（宣言的データフロー）
const greetingStep = GreetingWorkflow.addStep(GreetingFunction, {
  user_id: GreetingWorkflow.inputs.user_id,
});

GreetingWorkflow.addStep(Schema.slack.functions.SendMessage, {
  channel_id: GreetingWorkflow.inputs.channel_id,
  message: greetingStep.outputs.greeting,
});
```

`addStep` メソッドでワークフローにステップを追加します。第 1 引数に実行する Function、第 2 引数にその Function への入力を渡します。`addStep` の戻り値（`greetingStep`）にはそのステップの出力が格納され、次のステップで参照できます。この「ステップの出力を次のステップの入力に渡す」宣言的なデータフローが、Workflow 設計の核心です。

`interactivity` パラメータは、Link Trigger から起動する場合やフォーム表示等のインタラクティブなステップを使用する場合に必須となる特殊な型です。

### Trigger の定義

`triggers/greeting_trigger.ts` を新規作成します。

> 📁 完全なコードは `triggers/greeting_trigger.ts` を参照してください。

```typescript
// triggers/greeting_trigger.ts — Link Trigger の要点
const greetingTrigger: Trigger<typeof GreetingWorkflow.definition> = {
  type: TriggerTypes.Shortcut,
  name: "Greeting Trigger",
  workflow: `#/workflows/${GreetingWorkflow.definition.callback_id}`,
  inputs: {
    interactivity: { value: TriggerContextData.Shortcut.interactivity },
    channel_id: { value: TriggerContextData.Shortcut.channel_id },
    user_id: { value: TriggerContextData.Shortcut.user_id },
  },
};
```

`TriggerContextData.Shortcut` から `user_id`・`channel_id`・`interactivity` がランタイムに自動注入されるため、「誰が」「どのチャンネルで」起動したのかをハードコードする必要がありません。

### manifest.ts の更新

新しい Workflow を作成したら、`manifest.ts` に登録します。manifest に登録されていない Workflow は Slack Platform に認識されません。

> 📁 完全なコードは `manifest.ts` を参照してください。

```typescript
// manifest.ts — GreetingWorkflow の登録
export default Manifest({
  name: "MyStats",
  workflows: [GreetingWorkflow],
  botScopes: ["chat:write", "chat:write.public"],
  // ...
});
```

### 動作確認

第 3 章で学んだ `slack run` の流れと同じです。`slack run` を起動すると Trigger 作成を促されるので、`triggers/greeting_trigger.ts` を選択します。

```
⚡ Listing triggers installed to the app...
   There are no triggers installed for the app

⚡ Create a trigger
   Searching for trigger definition files under 'triggers/*'...
   Found 1 trigger definition file

? Choose a trigger definition file: triggers/greeting_trigger.ts

⚡ Trigger successfully created!

   Greeting Trigger (local) Ft0XXXXXXXXXX (shortcut)
   Created: 2026-03-08 02:13:31 +09:00 (1 second ago)
   Collaborators:
     your_user @ U0XXXXXXXX
   Can be found and used by:
     everyone in all workspaces in this org granted to this app
   https://slack.com/shortcuts/Ft0XXXXXXXXXX/...

✨ your_user of your-sandbox
Connected, awaiting events
```

生成された Link Trigger URL をチャンネルに貼り付けると、Trigger カードが表示されます。「**Start Workflow**」をクリックすると Greeting Workflow が実行され、挨拶メッセージが投稿されます。

![Link Trigger の実行と挨拶メッセージ](https://storage.googleapis.com/zenn-user-upload/00e5ac4085bb-20260308.png)

ターミナルには各ステップの実行ログが流れます。

```
2026-03-08 02:14:31 [info] [Wf0XXXXXXXXXX] Workflow 'Greeting Workflow' started
2026-03-08 02:14:32 [info] [Wf0XXXXXXXXXX] Workflow step 1 of 2 started
2026-03-08 02:14:32 [info] [Fn0XXXXXXXXXX] Function 'Greeting' (app function) started
2026-03-08 02:14:34 [info] [Fn0XXXXXXXXXX] Function 'Greeting' (app function) completed
2026-03-08 02:14:35 [info] [Wf0XXXXXXXXXX] Workflow step 2 of 2 started
2026-03-08 02:14:36 [info] [Fn0102] Function 'Send a message to a channel' (Slack function) completed
2026-03-08 02:14:38 [info] [Wf0XXXXXXXXXX] Workflow 'Greeting Workflow' completed
```

Workflow Builder の「Workflows」タブからも、GreetingWorkflow の 2 ステップ構成を確認できます。

![Workflow Builder での Greeting Workflow](https://storage.googleapis.com/zenn-user-upload/d9b48c68a572-20260308.png)

ここまでで、Custom Function・Workflow・Trigger を自分の手で作成する一連の流れを体験できました。以降のセクションでは、この基本パターンをさらに深掘りしていきます。

---

## Custom Function の設計思想

Slack Platform における Custom Function は、単なる「関数」ではありません。それは **Workflow を構成する最小のビルディングブロック** です。この設計思想を理解することが、保守性の高いアプリケーションを構築する鍵になります。

### UNIX 哲学との共通点

UNIX の世界には「1 つのプログラムは 1 つのことをうまくやれ」という有名な原則があります。`ls` はファイルを一覧し、`grep` はパターンを検索し、`sort` は並び替える。それぞれが単機能であるからこそ、パイプで組み合わせることで無限の処理パターンを実現できます。

```bash
# UNIX: 小さなコマンドをパイプで組み合わせる
ls -la | grep ".ts" | sort -k5 -n
```

Slack Platform の Custom Function もこれと同じ思想に立っています。1 つの Function は 1 つの責務を持ち、Workflow の `addStep` で組み合わせることで複雑な処理を構築します。

```
Function A (データ取得) → Function B (加工) → Function C (送信)
```

### Workflow Builder との自動統合

Custom Function を定義すると、その Function は **Workflow Builder のカスタムステップとして自動的に公開** されます。つまり、開発者がコードで書いた Function を、非エンジニアのチームメンバーが Workflow Builder の GUI からドラッグ＆ドロップで利用できるようになるのです。

これは Custom Function の設計に大きな影響を与えます。

- **入出力を明確に定義する**: Workflow Builder が適切な UI を表示するために、パラメータの型と説明を正確に記述する必要がある
- **1 つの Function に詰め込みすぎない**: GUI から使う場合、Function の役割が明確でないとユーザーが混乱する
- **エラーメッセージを人間が読める形にする**: Workflow Builder 経由で実行された場合、エラーはエンドユーザーに表示される可能性がある

本書の MyStats アプリでは Workflow Builder からの利用は主要なユースケースではありませんが、この設計原則に従うことで、コードの可読性と保守性が自然と向上します。

この設計原則を踏まえて、`DefineFunction` の各プロパティと型システムを詳しく見ていきましょう。

---

## DefineFunction の詳細

挨拶関数で `DefineFunction` の基本的な使い方を見ました。ここでは各プロパティの役割と制約をより詳しく解説します。

```typescript
import { DefineFunction, Schema } from "deno-slack-sdk/mod.ts";

export const MyFunction = DefineFunction({
  callback_id: "my_function",
  title: "マイファンクション",
  description: "この関数の説明文",
  source_file: "functions/my_function.ts",
  input_parameters: {
    properties: { /* ... */ },
    required: [ /* ... */ ],
  },
  output_parameters: {
    properties: { /* ... */ },
    required: [ /* ... */ ],
  },
});
```

### callback_id — 一意の識別子

`callback_id` は、アプリ内で Custom Function を一意に識別する文字列です。Slack Platform のランタイムは `callback_id` を使って Function のスキーマと実装を紐づけます。

```typescript
callback_id: "manage_channels_function",
```

命名にはいくつかの制約と慣例があります。

| ルール | 説明 |
|---|---|
| 一意性 | 同一アプリ内で重複は許されない |
| 使用可能文字 | 英小文字・数字・アンダースコア |
| 命名慣例 | `動詞_名詞_function` の形式（例: `manage_channels_function`） |
| 変更時の影響 | デプロイ済みアプリの `callback_id` を変更すると、既存の Workflow が壊れる |

特に最後の点は重要です。`callback_id` はアプリの外部インタフェースの一部であり、一度デプロイしたら基本的に変更しないものと考えてください。

### title と description — UI 表示用のメタデータ

`title` は Workflow Builder の UI やログに表示される関数名です。`description` はより詳細な説明文で、Workflow Builder でステップを選択する際のツールチップに表示されます。

```typescript
title: "ウォッチチャンネルの管理",
description: "対象チャンネルの追加・削除・一覧を管理する",
```

`title` は短く簡潔に（日本語で 20 文字程度まで）、`description` は Function が何をするのかを具体的に記述します。Workflow Builder 経由で他のチームメンバーが利用する可能性を考慮し、専門用語を避けた分かりやすい表現を心がけましょう。

### source_file — 実装ファイルへのパス

`source_file` はプロジェクトルートからの相対パスで、Function の実装が含まれるファイルを指定します。

```typescript
source_file: "functions/manage_channels.ts",
```

先頭に `./` や `/` を付けないよう注意してください。Slack Platform のランタイムはこのパスを使って実装ファイルを解決するため、パスが間違っていると実行時エラーになります。

```typescript
// 正しい
source_file: "functions/manage_channels.ts",

// 間違い
source_file: "./functions/manage_channels.ts",
source_file: "/functions/manage_channels.ts",
```

通常は `DefineFunction` と `SlackFunction`（ハンドラ）を同一ファイルに記述します。これにより `source_file` は常にそのファイル自身のパスとなり、混乱を避けられます。

### input_parameters と output_parameters — JSON Schema ベースの型定義

入出力パラメータは JSON Schema の構造に従って定義します。`properties` オブジェクトに各パラメータの名前と型を記述し、`required` 配列で必須パラメータを指定します。

```typescript
input_parameters: {
  properties: {
    user_id: {
      type: Schema.slack.types.user_id,
      description: "操作を行うユーザー",
    },
    operation: {
      type: Schema.types.string,
      description: "実行する操作（add / remove / list）",
    },
  },
  required: ["user_id", "operation"],
},
```

`required` に含まれないパラメータはオプショナルとなり、Workflow から呼び出す際に省略可能です。ハンドラ内では `undefined` チェックが必要になる点に注意してください。

---

## パラメータの型システム

Slack Platform の型システムは、汎用的な基本型（`Schema.types`）と Slack 固有の拡張型（`Schema.slack.types`）の 2 層で構成されています。

### 基本型: Schema.types

基本型は JSON Schema の標準的なデータ型に対応しています。

| 型 | 説明 | 使用例 |
|---|---|---|
| `Schema.types.string` | 文字列 | テキスト入力、メッセージ本文、操作種別 |
| `Schema.types.number` | 数値（浮動小数点を含む） | カウンター、割合、スコア |
| `Schema.types.boolean` | 真偽値 | フラグ、ON/OFF の切り替え |
| `Schema.types.integer` | 整数 | インデックス、件数、ページ番号 |
| `Schema.types.array` | 配列 | チャンネル ID のリスト、タグ一覧 |
| `Schema.types.object` | オブジェクト | 構造化データ、設定情報 |

`array` 型を使用する場合は、`items` プロパティで配列要素の型を指定する必要があります。

```typescript
channels: {
  type: Schema.types.array,
  items: {
    type: Schema.slack.types.channel_id,
  },
  description: "対象チャンネルのリスト",
},
```

### Slack 固有型: Schema.slack.types

Slack 固有型を使用すると、Workflow Builder 上で専用の選択 UI が自動的に表示されます。これは Custom Function を Workflow Builder から利用する際の大きな利点です。

| 型 | 説明 | Workflow Builder での UI |
|---|---|---|
| `Schema.slack.types.user_id` | ユーザー ID | ユーザー選択ピッカー |
| `Schema.slack.types.channel_id` | チャンネル ID | チャンネル選択ピッカー |
| `Schema.slack.types.timestamp` | タイムスタンプ | 日時選択ピッカー |
| `Schema.slack.types.interactivity` | インタラクションコンテキスト | （自動注入） |
| `Schema.slack.types.user_context` | ユーザーコンテキスト | （自動注入） |

Slack 固有型は内部的には文字列（`user_id` なら `U01ABCDEF` 形式）ですが、型情報を通じて Slack Platform のランタイムに「これはユーザー ID である」というセマンティクスを伝えます。ランタイムはこの情報を使って、ID の存在チェックやフォーマット検証を行います。

### 型の選び方の指針

基本型と Slack 固有型のどちらを使うべきか迷った場合は、以下の指針を参考にしてください。

```
Slack のエンティティ（ユーザー、チャンネル等）を指す場合
  → Schema.slack.types を使う（UI 連携・バリデーションの恩恵を受けられる）

アプリ固有のデータを扱う場合
  → Schema.types を使う（汎用的で柔軟）
```

本書の MyStats アプリでは、`user_id` や `channel_id` には Slack 固有型を、`operation`（操作種別）や `message`（結果メッセージ）には基本型の `string` を使います。

---

## 出力パラメータとワークフロー間のデータ受け渡し

Slack Platform の Workflow は、各ステップの出力を次のステップの入力に受け渡すことでデータフローを構成します。このメカニズムを正しく理解することが、複数の Function を連携させる鍵となります。

### データ受け渡しの基本パターン

以下の例で、Function A の出力が Function B の入力にどのように渡されるかを見てみましょう。

```typescript
// functions/extract_stats.ts
export const ExtractStatsFunction = DefineFunction({
  callback_id: "extract_stats_function",
  title: "統計情報の抽出",
  source_file: "functions/extract_stats.ts",
  input_parameters: {
    properties: {
      channel_id: { type: Schema.slack.types.channel_id },
    },
    required: ["channel_id"],
  },
  output_parameters: {
    properties: {
      message_count: { type: Schema.types.integer },
      summary: { type: Schema.types.string },
    },
    required: ["message_count", "summary"],
  },
});
```

```typescript
// functions/format_report.ts
export const FormatReportFunction = DefineFunction({
  callback_id: "format_report_function",
  title: "レポートのフォーマット",
  source_file: "functions/format_report.ts",
  input_parameters: {
    properties: {
      message_count: { type: Schema.types.integer },
      summary: { type: Schema.types.string },
    },
    required: ["message_count", "summary"],
  },
  output_parameters: {
    properties: {
      formatted_report: { type: Schema.types.string },
    },
    required: ["formatted_report"],
  },
});
```

これら 2 つの Function を Workflow で連結する場合、`addStep` の戻り値を介してデータを受け渡します。

```typescript
// workflows/stats_workflow.ts
import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { ExtractStatsFunction } from "../functions/extract_stats.ts";
import { FormatReportFunction } from "../functions/format_report.ts";

const StatsWorkflow = DefineWorkflow({
  callback_id: "stats_workflow",
  title: "Stats Workflow",
  input_parameters: {
    properties: {
      channel_id: { type: Schema.slack.types.channel_id },
      report_channel_id: { type: Schema.slack.types.channel_id },
    },
    required: ["channel_id", "report_channel_id"],
  },
});

// Step 1: 統計情報を抽出
const extractStep = StatsWorkflow.addStep(ExtractStatsFunction, {
  channel_id: StatsWorkflow.inputs.channel_id,
});

// Step 2: レポートをフォーマット（Step 1 の出力を入力に使用）
const formatStep = StatsWorkflow.addStep(FormatReportFunction, {
  message_count: extractStep.outputs.message_count,
  summary: extractStep.outputs.summary,
});

// Step 3: フォーマット済みレポートを送信
StatsWorkflow.addStep(Schema.slack.functions.SendMessage, {
  channel_id: StatsWorkflow.inputs.report_channel_id,
  message: formatStep.outputs.formatted_report,
});
```

### 型の一致が必須

ステップ間でデータを受け渡す際、**出力パラメータの型と入力パラメータの型が一致していなければなりません**。例えば、`ExtractStatsFunction` の `message_count` が `Schema.types.integer` であるのに対し、`FormatReportFunction` の `message_count` が `Schema.types.string` だった場合、Slack Platform はスキーマ検証の段階でエラーを報告します。

```typescript
// ✅ 型が一致 — 正常に動作
// ExtractStats の output:  message_count: Schema.types.integer
// FormatReport の input:   message_count: Schema.types.integer

// ❌ 型が不一致 — スキーマ検証エラー
// ExtractStats の output:  message_count: Schema.types.integer
// FormatReport の input:   message_count: Schema.types.string
```

この型チェックはデプロイ時（`slack deploy`）またはローカル実行時（`slack run`）に行われるため、実行前に不整合を検出できます。型の不一致によるランタイムエラーを未然に防げるのは、Slack Platform の型システムの大きな利点です。

### データフローの図解

上記の例でのデータフローを整理すると以下のようになります。

```
Workflow inputs
  ├── channel_id ──────────────────→ ExtractStatsFunction.input
  └── report_channel_id ──────────→ SendMessage.input
                                     ↑
ExtractStatsFunction.output          │
  ├── message_count ──→ FormatReportFunction.input
  └── summary ─────────→ FormatReportFunction.input
                                     │
FormatReportFunction.output          │
  └── formatted_report ──────────────┘
```

Workflow の入力、各ステップの出力が、それぞれ適切なステップの入力に流れていく構造が見て取れます。このデータフローは `addStep` の呼び出し順と戻り値の参照によって宣言的に記述されるため、コードを読むだけで処理の流れを追えます。

---

## 実装: manage_channels_function の骨格

ここからは、MyStats アプリの実際の機能を実装していきます。最初に作るのは「ウォッチチャンネル管理」機能です。ユーザーが活動データを収集したいチャンネルを登録・削除・一覧表示するための Function です。

本章ではデータの永続化（Datastore）を扱わないため、スタブ実装としてメッセージを返すだけの骨格を作ります。第 7 章で Datastore を導入した際に、このスタブを実際の CRUD 処理に差し替えます。

`functions/manage_channels.ts` を新規作成し、以下のコードを記述してください。

> 📁 完全なコードは `functions/manage_channels.ts` を参照してください。

```typescript
// functions/manage_channels.ts — スキーマ定義の要点
export const ManageChannelsFunction = DefineFunction({
  callback_id: "manage_channels_function",
  title: "ウォッチチャンネルの管理",
  source_file: "functions/manage_channels.ts",
  input_parameters: {
    properties: {
      user_id: { type: Schema.slack.types.user_id },
      operation: { type: Schema.types.string },         // enum 未サポートのため string
      target_channel_id: { type: Schema.slack.types.channel_id },
    },
    required: ["user_id", "operation"],  // target_channel_id はオプショナル
  },
  output_parameters: {
    properties: {
      message: { type: Schema.types.string },
    },
    required: ["message"],
  },
});

// ハンドラ: switch による操作の分岐（スタブ実装）
export default SlackFunction(
  ManageChannelsFunction,
  ({ inputs }) => {
    switch (inputs.operation) {
      case "add":
        return { outputs: { message: `チャンネル <#${inputs.target_channel_id}> を追加する処理（未実装）` } };
      case "remove":
        return { outputs: { message: `チャンネル <#${inputs.target_channel_id}> を削除する処理（未実装）` } };
      case "list":
        return { outputs: { message: "登録チャンネル一覧の取得処理（未実装）" } };
      default:
        return { error: `不明な操作: ${inputs.operation}` };  // Workflow を即座に停止
    }
  },
);
```

このコードの構造を詳しく見ていきましょう。

### スキーマ定義の解説

`ManageChannelsFunction` のスキーマ定義には、冒頭の `GreetingFunction` にはなかったいくつかの特徴があります。

**オプショナルパラメータの活用**

`required` 配列に `"target_channel_id"` が含まれていないことに注目してください。`list` 操作ではチャンネル ID が不要であるため、`target_channel_id` はオプショナルパラメータとして定義しています。

```typescript
required: ["user_id", "operation"],
// target_channel_id は required に含まれない → オプショナル
```

これにより、`list` 操作時には `target_channel_id` を省略して Workflow から呼び出せます。一方、`add` や `remove` 操作時にはチャンネル ID が必要ですが、その検証は Function のハンドラ内で行います。スキーマレベルの `required` と、ビジネスロジックレベルの必須チェックを分離する設計パターンです。

**operation パラメータの設計**

`operation` は `Schema.types.string` で定義していますが、実際に受け付ける値は `"add"`、`"remove"`、`"list"` の 3 つに限定されています。Slack Platform の `DefineFunction` は現時点で列挙型（enum）を直接サポートしていないため、文字列型として定義し、ハンドラ内の `switch` 文でバリデーションを行っています。

`default` ケースで `{ error: ... }` を返すことで、未知の操作が渡された場合にワークフローを安全に停止させます。

### ハンドラの switch パターン

1 つの Function で複数の操作をサポートする場合、`switch` 文による分岐は効果的なパターンです。

```typescript
export default SlackFunction(
  ManageChannelsFunction,
  ({ inputs }) => {
    switch (inputs.operation) {
      case "add":
        // 追加処理
        return { outputs: { message: "..." } };
      case "remove":
        // 削除処理
        return { outputs: { message: "..." } };
      case "list":
        // 一覧処理
        return { outputs: { message: "..." } };
      default:
        // 未知の操作 → エラー
        return { error: `不明な操作: ${inputs.operation}` };
    }
  },
);
```

このパターンには以下の利点があります。

- **操作ごとのロジックが明確に分離される**: 各 `case` ブロックが独立した処理単位となる
- **新しい操作の追加が容易**: `case` を追加するだけで拡張できる
- **未知の操作に対する安全弁がある**: `default` ケースでエラーを返す

一方で、操作が増えすぎた場合は Function を分割することを検討してください。UNIX 哲学に従い、1 つの Function が過度に多くの責務を持たないよう注意します。目安として、`case` が 5 つを超えたら分割を検討するのがよいでしょう。

> **Note**: 本章ではスタブ実装のため `switch` 文で各操作を並べていますが、第 7 章で Datastore を使った完全実装に差し替える際には、各操作を `handleAdd()`・`handleRemove()`・`handleList()` のような独立した関数に分離します。操作ごとのロジックが長くなった場合に、関数分離によって可読性と保守性を向上させるリファクタリングパターンです。

### Slack のメッセージフォーマット

ハンドラ内で使用している `<#${inputs.target_channel_id}>` は、Slack の mrkdwn 記法でチャンネルをリンクとして表示するための書式です。

```typescript
message: `チャンネル <#${inputs.target_channel_id}> を追加する処理（未実装）`,
```

Slack で表示されると、`<#C01ABCDEF>` は `#general` のようにクリック可能なチャンネルリンクに変換されます。同様に、`<@U01ABCDEF>` はユーザーのメンションに変換されます。これらの記法は Slack API 全般で使用されるもので、Custom Function 固有のものではありません。

---

## エラーハンドリング

Custom Function のエラーハンドリングには 2 つのパターンがあります。用途を正しく使い分けることが、信頼性の高い Workflow を構築する上で非常に重要です。

### パターン 1: error リターン — Workflow を停止する

```typescript
return { error: `不明な操作: ${inputs.operation}` };
```

`error` プロパティを含むオブジェクトを返すと、**Workflow の実行が即座に停止** します。後続のステップは実行されず、エラーメッセージが Slack Platform のログに記録されます。Workflow の起動者にはエラー通知が送られます。

**使用すべき場面: システムエラー**

| シナリオ | 例 |
|---|---|
| データベース障害 | Datastore への読み書きが失敗した |
| Slack API エラー | API 呼び出しがステータス 500 を返した |
| 想定外の入力 | 未定義の操作が渡された |
| 回復不可能な状態 | 必要なリソースが存在しない |

これらのケースでは、後続のステップを実行しても意味がないため、Workflow を停止するのが適切です。

### パターン 2: outputs でエラーメッセージを返す — Workflow を継続する

```typescript
return {
  outputs: {
    message: "エラー: 指定されたチャンネルは既に登録されています",
  },
};
```

`outputs` にエラー内容を含めて返すと、**Workflow は正常に実行を続けます**。後続のステップ（例えばメッセージ送信）が実行されるため、エラーの内容をユーザーに通知できます。

**使用すべき場面: ビジネスロジックエラー**

| シナリオ | 例 |
|---|---|
| 重複操作 | 既に登録済みのチャンネルを再度追加しようとした |
| 上限超過 | ウォッチチャンネル数が上限に達した |
| 不正な入力値 | 操作に対してチャンネル ID が指定されていない |
| 権限不足 | 対象チャンネルへのアクセス権がない |

これらのケースでは、エラーの内容をユーザーにフィードバックし、修正の機会を与えることが望ましいため、Workflow を継続してメッセージを送信します。

### 具体的な実装例

以下に、両パターンを使い分ける実装例を示します。

```typescript
// エラーハンドリング強化版の例（抜粋）
async ({ inputs, client }) => {
  // ビジネスロジックエラー → outputs で返す（Workflow 継続）
  if ((inputs.operation === "add" || inputs.operation === "remove") && !inputs.target_channel_id) {
    return { outputs: { message: "エラー: チャンネルの指定が必要です" } };
  }

  case "add": {
    try {
      // Datastore 操作（第7章で実装）
      return { outputs: { message: `チャンネル <#${inputs.target_channel_id}> を追加しました` } };
    } catch (e) {
      return { error: `予期しないエラー: ${e.message}` };  // システムエラー → Workflow を停止
    }
  }
  // ...
}
```

### 例外を throw してはいけない

Slack Platform の Function ハンドラでは、**例外を throw することは避けてください**。throw された例外は Slack Platform のランタイムによって適切にキャッチされない場合があり、予期しない動作の原因になります。

```typescript
// ❌ やってはいけない
export default SlackFunction(
  MyFunction,
  ({ inputs }) => {
    if (!inputs.target_channel_id) {
      throw new Error("チャンネル ID が必要です");
      // ランタイムが適切にハンドルしない可能性がある
    }
    // ...
  },
);

// ✅ 正しいやり方
export default SlackFunction(
  MyFunction,
  ({ inputs }) => {
    if (!inputs.target_channel_id) {
      return { error: "チャンネル ID が必要です" };
      // Workflow が安全に停止し、エラーがログに記録される
    }
    // ...
  },
);
```

例外を使う代わりに、常に `{ error: "..." }` または `{ outputs: { ... } }` のいずれかを明示的に返すようにしてください。`try-catch` で外部 API 呼び出しの例外を捕捉する場合も、`catch` ブロック内で `{ error: "..." }` を返す形にします。

---

## テストの基礎

Slack Platform（Deno SDK）は、Custom Function のテストを支援するユーティリティを提供しています。ここでは Deno の標準テストランナーと `SlackFunctionTester` を使ったテストの書き方を学びます。

### テスト環境のセットアップ

Deno にはテストランナーが組み込まれているため、追加のテストフレームワークをインストールする必要はありません。テストファイルの命名規則は `*_test.ts` または `*.test.ts` です。

本書では `*_test.ts` の命名規則を採用し、テスト対象のファイルと同じディレクトリに配置します。

```
functions/
├── manage_channels.ts           # 実装
└── manage_channels_test.ts      # テスト
```

### SlackFunctionTester の使い方

`deno-slack-sdk` が提供する `SlackFunctionTester` は、Slack Platform のランタイム環境をモックし、Function のハンドラを単体テストするためのユーティリティです。

`functions/manage_channels_test.ts` を新規作成し、以下のコードを記述してください。

> 📁 完全なコードは `functions/manage_channels_test.ts` を参照してください。

```typescript
// functions/manage_channels_test.ts — テストの基本パターン
import { assertEquals } from "https://deno.land/std/assert/mod.ts";
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import ManageChannelsHandler from "./manage_channels.ts";

const { createContext } = SlackFunctionTester("manage_channels_function");

// 正常系: outputs にメッセージがあり、error は undefined
Deno.test("list 操作で結果メッセージが返される", async () => {
  const inputs = { user_id: "U012AB3CD", operation: "list" };
  const result = await ManageChannelsHandler(createContext({ inputs }));
  assertEquals(result.outputs?.message !== undefined, true);
  assertEquals(result.error, undefined);
});

// 異常系: error が返り、outputs は undefined
Deno.test("不正な操作でエラーが返される", async () => {
  const inputs = { user_id: "U012AB3CD", operation: "invalid" };
  const result = await ManageChannelsHandler(createContext({ inputs }));
  assertEquals(result.error !== undefined, true);
  assertEquals(result.outputs, undefined);
});
```

### テストコードの解説

**インポート**

```typescript
import { assertEquals } from "https://deno.land/std/assert/mod.ts";
import { SlackFunctionTester } from "deno-slack-sdk/mod.ts";
import ManageChannelsHandler from "./manage_channels.ts";
```

- `assertEquals` は Deno 標準ライブラリのアサーション関数です。2 つの値が等しいことを検証します
- `SlackFunctionTester` は Slack SDK が提供するテストユーティリティです
- `ManageChannelsHandler` は `manage_channels.ts` の `default export`（`SlackFunction` でラップされたハンドラ）です。名前付きエクスポートの `ManageChannelsFunction`（スキーマ定義）ではなく、デフォルトエクスポートをインポートする点に注意してください

**テストコンテキストの作成**

```typescript
const { createContext } = SlackFunctionTester("manage_channels_function");
```

`SlackFunctionTester` に `callback_id` を渡すと、`createContext` 関数が返されます。この関数は Function ハンドラが期待するコンテキストオブジェクト（`inputs`、`client`、`env` など）を模擬するテスト用のヘルパーです。

**テストケースの構造**

各テストは `Deno.test` で定義します。第 1 引数にテスト名、第 2 引数にテスト関数を渡します。

```typescript
Deno.test("テスト名", async () => {
  // 1. 入力データを準備
  const inputs = { user_id: "U012AB3CD", operation: "list" };

  // 2. ハンドラを実行
  const result = await ManageChannelsHandler(createContext({ inputs }));

  // 3. 結果を検証
  assertEquals(result.outputs?.message !== undefined, true);
});
```

テストは「準備（Arrange）→ 実行（Act）→ 検証（Assert）」の 3 段階で構成されています。この AAA パターンに従うと、テストの意図が明確になり、保守しやすいテストコードになります。

### テストの実行

テストを実行するには、ターミナルで以下のコマンドを使用します。

```bash
deno test functions/manage_channels_test.ts
```

すべてのテストが成功すると、以下のような出力が得られます。

```
running 4 tests from ./functions/manage_channels_test.ts
list 操作で結果メッセージが返される ... ok (3ms)
add 操作でチャンネル追加メッセージが返される ... ok (1ms)
remove 操作でチャンネル削除メッセージが返される ... ok (1ms)
不正な操作でエラーが返される ... ok (1ms)

ok | 4 passed | 0 failed (15ms)
```

プロジェクト全体のテストを実行する場合は、プロジェクトルートで引数なしの `deno test` を実行します。

```bash
deno test
```

Deno のテストランナーは `*_test.ts` および `*.test.ts` にマッチするファイルを自動的に検出して実行します。

### テストを書く際のポイント

Custom Function のテストでは、以下の点を意識してください。

| ポイント | 説明 |
|---|---|
| 正常系と異常系の両方をテストする | 期待通りの入力だけでなく、不正な入力に対する挙動も検証する |
| `error` と `outputs` の排他性を確認する | 正常系では `error` が `undefined`、異常系では `outputs` が `undefined` であることを検証する |
| テスト名は日本語で具体的に書く | 何をテストしているかが一目で分かるテスト名にする |
| 外部依存はモックする | Datastore や Slack API への呼び出しは、第 7 章以降でモックの方法を扱う |

テストは「書いて終わり」ではなく、コードを変更するたびに実行する習慣をつけてください。特に `switch` の分岐を増やした場合は、新しいケースに対応するテストを必ず追加します。

---

## まとめ

本章では Custom Function の設計思想から実装・テストまでを一通り学びました。振り返ると、以下の内容をカバーしました。

| トピック | 学んだこと |
|---|---|
| 設計思想 | UNIX 哲学に基づく「1 Function = 1 責務」の原則 |
| DefineFunction | `callback_id`・`title`・`source_file`・パラメータ定義の詳細 |
| 型システム | `Schema.types`（基本型）と `Schema.slack.types`（Slack 固有型）の使い分け |
| データ受け渡し | `addStep` の戻り値を介した Function 間のデータフロー |
| 実装 | `ManageChannelsFunction` の骨格（switch パターンによる複数操作の分岐） |
| エラーハンドリング | `error` リターン（Workflow 停止）と `outputs` によるエラー通知（Workflow 継続）の使い分け |
| テスト | `SlackFunctionTester` と Deno テストランナーによる単体テスト |

本章で作成した `ManageChannelsFunction` はスタブ実装ですが、以下の 2 つのパターンは本番実装でもそのまま使えます。

- **DefineFunction（スキーマ） → SlackFunction（ハンドラ）** という定義と実装の分離パターン
- **error リターンと outputs エラーメッセージ** の使い分けパターン

次章（第 5 章）では Workflow の詳細に踏み込み、フォーム入力（`OpenForm` ビルトイン Function）を使ったインタラクティブな操作フローを構築します。ユーザーが Slack 上のフォームからチャンネルを選択し、操作を指定できる UI を実装します。

そして第 7 章では、本章で作成した `ManageChannelsFunction` のスタブ部分を Datastore を使った実際の CRUD 処理に差し替え、完全に動作するウォッチチャンネル管理機能を完成させます。
