# Workflow Builder連携

**目的**: Workflow の設計思想とデータフロー、組み込み Function（OpenForm・SendMessage）の使い方を理解し、MyStats のチャンネル管理ワークフローを実装する

前章では Custom Function の実装パターン――入力検証・エラーハンドリング・非同期処理――を学びました。しかし Function 単体では、ユーザーからの入力を受け取ったり結果を通知したりすることはできません。Function を実際に活用するには、**Workflow** というパイプラインに組み込み、Trigger から起動可能な形にする必要があります。

本章では Workflow の設計思想を掘り下げたうえで、Slack Platform が提供する組み込み Function（OpenForm・SendMessage）を活用し、**フォーム入力 → 処理 → 結果通知** という実践的なパターンを構築します。さらに、コードで定義した Custom Function が Workflow Builder の GUI にどのように統合されるのかを解説し、開発者と非開発者の協業モデルについても触れます。

---

## Workflowとは

第 3 章で簡単に紹介しましたが、ここで改めて Workflow の本質を整理します。

**Workflow** は、複数の Function を順番に実行する **パイプライン** です。各 Function をステップとして連結し、あるステップの出力を次のステップの入力に渡すことで、一連の処理フローを宣言的に記述します。

### DefineWorkflow で骨格を作る

Workflow の定義には `DefineWorkflow` を使用します。`DefineFunction` と同様に、`callback_id`（一意な識別子）と `input_parameters`（入力パラメータ）を宣言します。

```typescript
import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";

export const MyWorkflow = DefineWorkflow({
  callback_id: "my_workflow",
  title: "My Workflow",
  description: "ワークフローの説明",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      user_id: { type: Schema.slack.types.user_id },
    },
    required: ["interactivity", "user_id"],
  },
});
```

`input_parameters` は Trigger から渡される値を受け取るためのスキーマです。Link Trigger から起動する場合、`interactivity`（ユーザーインタラクションのコンテキスト）は必ず必要になります。`user_id` や `channel_id` は Trigger の `TriggerContextData` から自動的に注入される値で、Workflow 内の各ステップに引き渡すためにここで受け取ります。

### addStep でステップを組み立てる

Workflow にステップを追加するには `addStep` メソッドを使います。第 1 引数に実行する Function、第 2 引数にその Function への入力パラメータを渡します。

```typescript
const stepA = MyWorkflow.addStep(FunctionA, {
  param1: MyWorkflow.inputs.user_id,
});

const stepB = MyWorkflow.addStep(FunctionB, {
  param2: stepA.outputs.result,
});
```

`addStep` の戻り値はステップオブジェクトで、`.outputs` プロパティを通じてそのステップの出力にアクセスできます。この出力を次のステップの入力として渡すことで、ステップ間のデータフローが構築されます。

### Workflow間のデータフロー

Trigger がコンテキストデータ（interactivity, user_id, channel_id）を Workflow.inputs に注入し、各 Step は前の Step の outputs を inputs として参照します。どのステップからも Workflow.inputs を直接参照でき、宣言的にデータフローが定義されます。

```
Trigger
  |  interactivity, user_id, channel_id
  v
Workflow.inputs
  |
  +---> Step A (FunctionA)
  |      inputs:  { user_id: Workflow.inputs.user_id }
  |      outputs: { result: "..." }
  |
  +---> Step B (FunctionB)
  |      inputs:  { data: stepA.outputs.result }
  |      outputs: { message: "..." }
  |
  +---> Step C (SendMessage)
         inputs:  { channel_id: ..., message: stepB.outputs.message }
```

この図の重要なポイントは以下の 3 つです。

1. **Trigger → Workflow**: Trigger のコンテキストデータ（`user_id` 等）が Workflow の `inputs` に注入される
2. **Step A → Step B**: Step A の `outputs` を Step B の `inputs` として参照する（`stepA.outputs.xxx`）
3. **Workflow.inputs の共有**: どのステップからも `Workflow.inputs` を直接参照できる

この宣言的なデータフロー記述が Slack Platform の Workflow 設計の核心です。実行時のデータ受け渡しをコードで明示的に記述するため、各ステップの依存関係が一目で分かります。

---

## Workflow Builderとの関係

Slack Platform で定義した Custom Function や Workflow は、Slack の **Workflow Builder**（GUI ツール）と連携します。この連携により、開発者と非開発者が協業できるエコシステムが実現されます。

### Custom FunctionはWorkflow Builderに自動表示される

`DefineFunction` で定義し、`manifest.ts` に登録された Custom Function は、Workflow Builder の「ステップを追加」画面に自動的に表示されます。非開発者は、この GUI 上で Custom Function をドラッグ＆ドロップし、コードを書かずにワークフローを組み立てることができます。

つまり、開発者が Custom Function としてロジックを実装すれば、そのロジックは **コードからもGUIからも** 利用可能になります。`DefineFunction` で設定した `title` や `description` が Workflow Builder 上のラベルとして表示され、`input_parameters` と `output_parameters` がフォームフィールドとして自動生成されます。

### コード定義 vs Workflow Builder

Workflow を作成する方法は 2 つあります。本書のようにコードで `DefineWorkflow` を使って定義する方法と、Workflow Builder の GUI で組み立てる方法です。それぞれの特性を以下の表にまとめます。

| 項目 | コード定義 | Workflow Builder |
|---|---|---|
| 作成者 | 開発者 | 誰でも |
| バージョン管理 | Git で管理可能 | なし |
| 再利用性 | `import` で他ファイルから参照可能 | コピーのみ |
| 複雑なロジック | Custom Function で自由に記述可能 | 組み込みステップの組み合わせに制限 |
| テスト | 単体テスト・CI 連携が可能 | 手動テストのみ |
| デプロイ | `slack deploy` で一括デプロイ | 保存時に即時反映 |

本書では再現性とバージョン管理の観点からコード定義を採用しますが、実際のプロジェクトでは **開発者がCustom Functionを作り、非開発者がWorkflow BuilderでWorkflowを組み立てる** という分業パターンが非常に有効です。たとえば、「メッセージ収集」「レポート生成」といったロジックは開発者が Custom Function として実装し、「毎朝 9 時にレポートを送信する」といった運用フローは管理者が Workflow Builder で組み立てる、という具合です。

---

## 組み込みFunction: OpenForm

Slack Platform には、よく使われる操作があらかじめ組み込み Function として用意されています。第 3 章では `SendMessage` を使いましたが、本章ではもうひとつの重要な組み込み Function である **OpenForm** を学びます。

`Schema.slack.functions.OpenForm` は、ユーザーにモーダルフォームを表示し、入力値を収集する組み込み Function です。ブラウザのフォームと同じように、テキスト入力・セレクトボックス・チャンネルピッカーなどの UI 要素を組み合わせてフォームを構成できます。

### 基本的な使い方

```typescript
const formStep = MyWorkflow.addStep(Schema.slack.functions.OpenForm, {
  title: "チャンネル管理",
  interactivity: MyWorkflow.inputs.interactivity,
  submit_label: "実行",
  fields: {
    elements: [
      {
        name: "operation",
        title: "操作を選択",
        type: Schema.types.string,
        enum: ["add", "remove", "list"],
        choices: [
          { value: "add", title: "チャンネルを追加" },
          { value: "remove", title: "チャンネルを削除" },
          { value: "list", title: "一覧を表示" },
        ],
      },
      {
        name: "target_channel",
        title: "対象チャンネル",
        type: Schema.slack.types.channel_id,
        description: "追加または削除するチャンネル（一覧表示の場合は不要）",
      },
    ],
    required: ["operation"],
  },
});
```

### interactivityパラメータ

OpenForm を使うには、`interactivity` パラメータが必須です。これはユーザーとのインタラクション権限を表すトークンのようなもので、「このユーザーに対してモーダルを表示してよい」という許可を Slack ランタイムに伝えます。

`interactivity` は Trigger が起動されたタイミングで生成され、`TriggerContextData` → Workflow の `input_parameters` → OpenForm の `interactivity` という経路で渡されます。この値がないとフォームを表示できないため、OpenForm を使う Workflow では `input_parameters` に必ず `interactivity` を含める必要があります。

### フォームフィールドの定義

`fields.elements` 配列の各要素がフォームの 1 フィールドに対応します。各フィールドに設定できるプロパティを以下にまとめます。

| プロパティ | 必須 | 説明 |
|---|---|---|
| `name` | はい | フィールドの識別子。`formStep.outputs.fields.xxx` でアクセスする際のキー |
| `title` | はい | フォーム上に表示されるラベル |
| `type` | はい | フィールドの型。`Schema.types.string`、`Schema.types.number`、`Schema.slack.types.channel_id` など |
| `description` | いいえ | フィールドの下に表示される補足説明テキスト |
| `enum` | いいえ | 選択肢の値リスト。指定するとセレクトボックスになる |
| `choices` | いいえ | `enum` と組み合わせて使用。各選択肢に表示用ラベル（`title`）を付ける |
| `default` | いいえ | フォーム表示時の初期値 |

`type` に Slack 固有型（`Schema.slack.types.channel_id`、`Schema.slack.types.user_id` など）を指定すると、Slack のネイティブ UI が自動的に使用されます。たとえば `channel_id` 型を指定するとチャンネルピッカーが表示され、ユーザーは一覧から視覚的にチャンネルを選択できます。

### requiredフィールドとオプショナルフィールド

`fields.required` 配列に含めたフィールド名は必須入力となり、ユーザーが値を入力せずにフォームを送信しようとするとバリデーションエラーが表示されます。`required` に含まれないフィールドはオプショナルとなり、空のまま送信できます。

上記の例では `operation` のみが必須で、`target_channel` はオプショナルです。一覧表示の場合はチャンネルの指定が不要なため、このような設計にしています。

### フォーム出力の参照

フォームの送信後、各フィールドの値は `formStep.outputs.fields` オブジェクトからアクセスできます。

```typescript
// フォームの出力を次のステップに渡す
const nextStep = MyWorkflow.addStep(SomeFunction, {
  operation: formStep.outputs.fields.operation,
  channel: formStep.outputs.fields.target_channel,
});
```

`formStep.outputs.fields.xxx` の `xxx` は、フィールド定義の `name` プロパティに対応します。この命名の一貫性が、フォーム入力と後続処理をシームレスに接続する鍵です。

---

## 組み込みFunction: SendMessage

`Schema.slack.functions.SendMessage` は、指定したチャンネルにメッセージを送信する組み込み Function です。第 3 章でも使用しましたが、ここで改めて詳細を確認します。

### パラメータ

| パラメータ | 型 | 必須 | 説明 |
|---|---|---|---|
| `channel_id` | `Schema.slack.types.channel_id` | はい | メッセージを送信するチャンネルの ID |
| `message` | `Schema.types.string` | はい | 送信するメッセージ本文 |

### チャンネルへの送信

最も基本的な使い方は、Workflow の入力から受け取った `channel_id` に対してメッセージを送信するパターンです。

```typescript
MyWorkflow.addStep(Schema.slack.functions.SendMessage, {
  channel_id: MyWorkflow.inputs.channel_id,
  message: "処理が完了しました。",
});
```

### DMへの送信（SendDm）

ユーザーへのダイレクトメッセージ（DM）を送信するには、専用の組み込み Function である `Schema.slack.functions.SendDm` を使用します。`SendDm` は `user_id` パラメータを受け取り、そのユーザーに直接メッセージを届けます。

```typescript
// SendDm でユーザーに DM を送信
MyWorkflow.addStep(Schema.slack.functions.SendDm, {
  user_id: MyWorkflow.inputs.user_id,
  message: "あなただけに送信されるメッセージです。",
});
```

処理結果を他のメンバーに見せたくない場合や、個人設定の確認メッセージを送る場合に活用できます。本章で実装するチャンネル管理ワークフローでも、操作結果をユーザーの DM に送信します。

> **SendMessage と SendDm の使い分け**: `SendMessage` はチャンネルへの投稿用（`channel_id` を受け取る）、`SendDm` はユーザーへの DM 用（`user_id` を受け取る）です。DM 送信には必ず `SendDm` を使用してください。

---

## 実装: channel_manage_workflow

ここまでの知識を統合し、MyStats のチャンネル管理ワークフローを実装します。このワークフローは以下の 3 ステップで構成されます。

1. **OpenForm** でユーザーに操作内容を入力させる
2. **ManageChannelsFunction**（Custom Function）で実際のチャンネル管理処理を行う
3. **SendDm** で処理結果をユーザーの DM に通知する

`workflows/channel_manage_workflow.ts` を新規作成し、以下のコードを記述します。

> 📁 完全なコードは `workflows/channel_manage_workflow.ts` を参照してください。

```typescript
// workflows/channel_manage_workflow.ts — 3ステップ構成の要点
const ChannelManageWorkflow = DefineWorkflow({
  callback_id: "channel_manage_workflow",
  title: "チャンネル管理",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      user_id: { type: Schema.slack.types.user_id },
    },
    required: ["interactivity", "user_id"],
  },
});

// Step 1: OpenForm でユーザー入力を収集
const formStep = ChannelManageWorkflow.addStep(Schema.slack.functions.OpenForm, {
  title: "チャンネル管理",
  interactivity: ChannelManageWorkflow.inputs.interactivity,
  submit_label: "実行",
  fields: {
    elements: [
      { name: "operation", title: "操作を選択", type: Schema.types.string,
        enum: ["add", "remove", "list"],
        choices: [
          { value: "add", title: "チャンネルを追加" },
          { value: "remove", title: "チャンネルを削除" },
          { value: "list", title: "一覧を表示" },
        ] },
      { name: "target_channel_id", title: "対象チャンネル", type: Schema.slack.types.channel_id },
    ],
    required: ["operation"],  // target_channel_id はオプショナル
  },
});

// Step 2: フォーム出力を Custom Function に渡す
const manageStep = ChannelManageWorkflow.addStep(ManageChannelsFunction, {
  user_id: ChannelManageWorkflow.inputs.user_id,
  operation: formStep.outputs.fields.operation,         // ← formStep.outputs.fields.xxx
  target_channel_id: formStep.outputs.fields.target_channel_id,
});

// Step 3: 結果を DM に送信
ChannelManageWorkflow.addStep(Schema.slack.functions.SendDm, {
  user_id: ChannelManageWorkflow.inputs.user_id,
  message: manageStep.outputs.message,
});

export default ChannelManageWorkflow;
```

### コードの全体構造

このワークフローは、本章で解説してきた要素をすべて組み合わせた実践的な例です。コードの構造を分解して確認しましょう。

### DefineWorkflow — ワークフローの宣言

```typescript
const ChannelManageWorkflow = DefineWorkflow({
  callback_id: "channel_manage_workflow",
  title: "チャンネル管理",
  description: "ウォッチチャンネルの追加・削除・一覧",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      user_id: { type: Schema.slack.types.user_id },
    },
    required: ["interactivity", "user_id"],
  },
});
```

`export default` は Workflow 定義の後、ステップ追加をすべて記述した後にファイル末尾に配置しています。Datastore と同じく default export パターンを採用しています。

`input_parameters` に `interactivity` と `user_id` を定義しています。`interactivity` は Step 1 の OpenForm で必要になるため、`channel_id` は不要です（結果を DM に送るため、チャンネル ID ではなくユーザー ID を使います）。

### Step 1: OpenForm — ユーザー入力の収集

フォームには 2 つのフィールドを配置しています。

- **operation**（必須）: 操作の種別を選択するセレクトボックス。`enum` と `choices` を組み合わせ、値（`"add"`, `"remove"`, `"list"`）に対して日本語のラベルを付けています
- **target_channel_id**（オプショナル）: 対象チャンネルを選択するチャンネルピッカー。`Schema.slack.types.channel_id` 型を指定しているため、Slack のネイティブチャンネルピッカー UI が自動的に表示されます

`target_channel_id` を `required` に含めていないのは、一覧表示（`"list"`）の場合にはチャンネルの指定が不要なためです。

### Step 2: ManageChannelsFunction — ビジネスロジックの実行

```typescript
const manageStep = ChannelManageWorkflow.addStep(ManageChannelsFunction, {
  user_id: ChannelManageWorkflow.inputs.user_id,
  operation: formStep.outputs.fields.operation,
  target_channel_id: formStep.outputs.fields.target_channel_id,
});
```

ここでデータフローの接続が行われています。注目すべきは `formStep.outputs.fields.operation` と `formStep.outputs.fields.target_channel_id` の参照方法です。OpenForm の出力は `outputs.fields` の下に、各フィールドの `name` をキーとしてぶら下がります。この `formStep.outputs.fields.xxx` パターンは、OpenForm を使うすべてのワークフローで共通です。

`user_id` は Workflow の入力から直接取得しています。フォームには含めず、Trigger のコンテキストデータから自動的に取得する値です。

> **Note**: ManageChannelsFunction の内部実装は第 7 章で `handleAdd()` / `handleRemove()` / `handleList()` の 3 つの関数に分離しますが、Workflow から見た入出力インターフェースは変わりません。これが Function の責務分離の利点です。

### Step 3: SendDm — DMで結果通知

```typescript
ChannelManageWorkflow.addStep(Schema.slack.functions.SendDm, {
  user_id: ChannelManageWorkflow.inputs.user_id,
  message: manageStep.outputs.message,
});
```

`SendDm` に `user_id` を渡すことで、操作結果をユーザーの DM に送信します。チャンネル管理の結果は操作したユーザー本人だけが知ればよい情報なので、DM での通知が適切です。

`message` には `manageStep.outputs.message` を渡しています。これは ManageChannelsFunction が返す処理結果のメッセージです。

### データフローの全体像

3 つのステップのデータフローを図示すると以下のようになります。Trigger から interactivity と user_id が Workflow に注入され、Step 1 の OpenForm でユーザー入力を取得し、Step 2 の ManageChannelsFunction でチャンネル操作を実行し、Step 3 の SendDm で結果を DM に送信します。

```
Trigger
  |  interactivity, user_id
  v
ChannelManageWorkflow.inputs
  |
  +---> Step 1: OpenForm
  |      inputs:  interactivity
  |      outputs: fields.operation, fields.target_channel_id
  |
  +---> Step 2: ManageChannelsFunction
  |      inputs:  user_id (<- Workflow.inputs)
  |               operation (<- Step 1)
  |               target_channel_id (<- Step 1)
  |      outputs: message
  |
  +---> Step 3: SendDm
         inputs:  user_id (<- Workflow.inputs.user_id)
                  message (<- Step 2)
```

**Form → Process → Notify** という 3 ステップのパターンは、Slack Platform アプリで最も頻繁に登場するワークフロー構成です。ユーザーからの入力を受け取り、何らかの処理を行い、結果を返す――多くのユースケースがこのパターンに収まります。

---

## manifest.ts の更新

新しい Workflow を作成したら、`manifest.ts` に登録する必要があります。第 4 章で作成した `GreetingWorkflow` はそのまま残しても、削除しても構いません。ここでは `ChannelManageWorkflow` を追加する形で更新します。

> 📁 完全なコードは `manifest.ts` を参照してください。

```typescript
// manifest.ts — ChannelManageWorkflow の追加
export default Manifest({
  name: "MyStats",
  workflows: [GreetingWorkflow, ChannelManageWorkflow],
  botScopes: ["commands", "chat:write"],
  // ...
});
```

`workflows` 配列に `ChannelManageWorkflow` を追加するだけです。`manifest.ts` はアプリの「目次」のような存在で、ここに登録されていない Workflow は Slack Platform に認識されません。

なお、第 4 章で作成した `GreetingWorkflow` は動作確認用のサンプルです。今後の章で不要になったら `workflows` 配列から外し、対応するファイルを削除して構いません。本章以降は MyStats の本来の機能を中心に進めていきます。

---

## Triggerの更新と動作確認

ChannelManageWorkflow を起動するための Link Trigger を作成します。`triggers/channel_manage_trigger.ts` を新規作成してください。

> 📁 完全なコードは `triggers/channel_manage_trigger.ts` を参照してください。

```typescript
// triggers/channel_manage_trigger.ts — channel_id を渡さない点がポイント
const channelManageTrigger: Trigger<typeof ChannelManageWorkflow.definition> = {
  type: TriggerTypes.Shortcut,
  name: "チャンネル管理",
  workflow: `#/workflows/${ChannelManageWorkflow.definition.callback_id}`,
  inputs: {
    interactivity: { value: TriggerContextData.Shortcut.interactivity },
    user_id: { value: TriggerContextData.Shortcut.user_id },
  },
};
```

第 4 章の Greeting Trigger と構造は同じです。`TriggerContextData.Shortcut` から `interactivity` と `user_id` を受け取り、Workflow に渡しています。今回は `channel_id` を渡していません。チャンネル管理ワークフローでは結果を DM に送信するため、Trigger 起動元のチャンネル ID は不要です。

### 動作確認の手順

1. **`slack run` でローカル開発サーバーを起動する**

```bash
slack run
```

2. **別のターミナルで Trigger を作成する**

```bash
slack trigger create --trigger-def triggers/channel_manage_trigger.ts
```

ワークスペースとアプリの選択では `(local)` と表示されている開発用アプリを選択します。

```
⚡ Trigger created
   Trigger ID:   Ft0XXXXXXXXX
   Trigger Type: shortcut
   Trigger Name: チャンネル管理
   URL: https://slack.com/shortcuts/Ft0XXXXXXXXX/xxxxxxxxxxxx
```

3. **Slack でリンクを貼り付けてクリックする**

任意のチャンネルにて生成された URL を貼り付けて送信し、表示されたリンクをクリックします。

4. **フォームが表示される**

リンクをクリックすると、モーダルフォームが表示されます。「操作を選択」のセレクトボックスと「対象チャンネル」のチャンネルピッカーが確認できるはずです。

5. **操作を選択して「実行」をクリックする**

フォームに入力後、「実行」ボタンをクリックすると ManageChannelsFunction が実行され、結果メッセージが DM に届きます。

```
MyStats APP  チャンネル #general を追加しました。
```

`slack run` を実行しているターミナルには以下のようなログが出力されます。

```
2026-03-05 14:00:00 [info] [Fn01] Function 'OpenForm' started
2026-03-05 14:00:05 [info] [Fn01] Function 'OpenForm' completed
2026-03-05 14:00:05 [info] [Fn02] Function 'ManageChannels' started
2026-03-05 14:00:05 [info] [Fn02] Function 'ManageChannels' completed
2026-03-05 14:00:05 [info] [Wf01] Workflow completed (channel_manage_workflow)
```

OpenForm の完了タイミングはユーザーがフォームを送信した瞬間です。フォームが表示されている間はステップが待機状態になり、送信されると次のステップに進みます。

---

## Block Kit フォームのTips

OpenForm を活用する上で知っておくと便利なテクニックをいくつか紹介します。

### デフォルト値の設定

フィールドに `default` プロパティを指定すると、フォーム表示時に初期値が入った状態になります。ユーザーが頻繁に選択する値をデフォルトに設定しておくと、操作の手間を省けます。

```typescript
{
  name: "operation",
  title: "操作を選択",
  type: Schema.types.string,
  enum: ["add", "remove", "list"],
  choices: [
    { value: "add", title: "チャンネルを追加" },
    { value: "remove", title: "チャンネルを削除" },
    { value: "list", title: "一覧を表示" },
  ],
  default: "list",  // デフォルトで「一覧を表示」が選択される
}
```

### descriptionによるユーザーガイダンス

`description` プロパティはフィールドの下に小さな補足テキストとして表示されます。入力の意図や注意事項をユーザーに伝えるのに適しています。

```typescript
{
  name: "target_channel_id",
  title: "対象チャンネル",
  type: Schema.slack.types.channel_id,
  description: "追加または削除するチャンネルを選択してください。一覧表示の場合は空欄のままで構いません。",
}
```

特にオプショナルフィールドでは、「いつ入力が必要で、いつ不要なのか」を `description` で説明しておくとユーザーが迷いません。

### 条件付きフィールド表示の制限

現在の Slack Platform SDK では、「操作が `add` の場合のみチャンネルフィールドを表示する」といった **条件付きフィールド表示** はサポートされていません。フォームのフィールドは常に全て表示されます。

この制約を回避するには、以下のいずれかのアプローチが考えられます。

1. **description で補足する**: 「一覧表示の場合は空欄のまま送信してください」と記載する
2. **Workflow を分割する**: 操作ごとに別々の Workflow を用意し、それぞれに専用フォームを持たせる
3. **Custom Function 内でバリデーションする**: 必須の組み合わせを Function のロジックで検証し、不備があればエラーメッセージを返す

本書では 1 と 3 の組み合わせを採用しています。`target_channel_id` をオプショナルにし、ManageChannelsFunction 内で「`add` または `remove` なのにチャンネルが指定されていない」場合はエラーメッセージを返す設計です。

### 将来の拡張: マルチセレクト

複数のチャンネルを一度に追加したい場合は、`type` に `Schema.types.array` を指定し、`items` で要素の型を定義します。

```typescript
{
  name: "target_channels",
  title: "対象チャンネル（複数選択可）",
  type: Schema.types.array,
  items: {
    type: Schema.slack.types.channel_id,
  },
  description: "ウォッチ対象に追加するチャンネルを複数選択できます",
}
```

この場合、出力値は `channel_id` の配列になります。後続の Function 側でも配列として受け取り、ループ処理を行う必要があります。本書では単一チャンネルの操作に留めますが、マルチセレクトへの拡張は比較的容易です。

---

## まとめ

本章では Workflow の設計思想を深く掘り下げ、組み込み Function を活用した実践的なワークフローを構築しました。

### 学んだこと

| 概念 | 内容 |
|---|---|
| Workflow | Function を順番に実行するパイプライン。`DefineWorkflow` → `addStep` で宣言的に構築する |
| データフロー | Step A の `outputs` を Step B の `inputs` に渡すことで、ステップ間のデータの流れを記述する |
| Workflow Builder連携 | Custom Function は Workflow Builder の GUI に自動表示され、非開発者でもワークフローを構築できる |
| OpenForm | ユーザーにフォームを表示し、入力値を `outputs.fields` から取得する組み込み Function |
| SendMessage / SendDm | チャンネルへのメッセージ送信には `SendMessage`（`channel_id` を指定）、DM 送信には `SendDm`（`user_id` を指定）を使う |

### 定着させたいパターン

本章で最も重要なのは **Form → Process → Notify** の 3 ステップパターンです。

```
OpenForm（入力収集）→ Custom Function（処理）→ SendDm（結果通知）
```

このパターンは Slack Platform アプリの設計において非常に汎用的です。今後の章でメッセージ収集やデータエクスポートの機能を追加する際にも、このパイプラインの「Process」部分を差し替えるだけで新しいワークフローを構築できます。

### MyStats の全ワークフロー構成（プレビュー）

以下の図は、MyStats アプリが最終的に持つ 3 つのワークフローの内部構成を示しています。本章で実装した channel_manage_workflow（左）は「フォーム → 処理 → DM 通知」の 3 ステップ構成です。第 8 章で実装する collect_workflow（中央）も同じ 3 ステップ構成をとります。第 10 章で実装する job_processor_workflow（右）は Scheduled Trigger から起動される単一ステップ構成です。

```mermaid
flowchart LR
    subgraph W1["channel_manage_workflow"]
        direction TB
        S1A[Step1: OpenForm] -->|Select operation| S1B[Step2: ManageChannelsFunction]
        S1B -->|Result message| S1C[Step3: SendDm]
    end

    subgraph W2["collect_workflow"]
        direction TB
        S2A[Step1: OpenForm] -->|Select period| S2B[Step2: StartCollectionFunction]
        S2B -->|Result message| S2C[Step3: SendDm]
    end

    subgraph W3["job_processor_workflow"]
        direction TB
        S3A[Step1: ProcessJobStepFunction]
    end
```

| ワークフロー | ステップ数 | 起動方法 |
|---|---|---|
| channel_manage_workflow | 3（Form → Process → Notify） | Link Trigger（手動） |
| collect_workflow | 3（Form → Process → Notify） | Link Trigger（手動） |
| job_processor_workflow | 1（Process のみ） | Scheduled Trigger（定期） |

### 作成・編集したファイル

| ファイル | 役割 |
|---|---|
| `workflows/channel_manage_workflow.ts` | チャンネル管理ワークフロー（OpenForm → ManageChannelsFunction → SendDm） |
| `triggers/channel_manage_trigger.ts` | チャンネル管理ワークフローを起動する Link Trigger |
| `manifest.ts` | ChannelManageWorkflow の登録を追加 |

次の第 6 章では、**4 種類の Trigger**（Link / Scheduled / Event / Webhook）を体系的に学びます。本章では Link Trigger のみを使いましたが、定期実行やイベント駆動のワークフローを構築するには、それぞれの Trigger の特性と使い分けを理解する必要があります。
