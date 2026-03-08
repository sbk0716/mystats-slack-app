# Datastoreで対象チャンネルを管理

**目的**: Slack Platform 組み込みの NoSQL データベース「Datastore」の仕組みと CRUD 操作を理解し、第 4 章で作成した `ManageChannelsFunction` のスタブを完全な実装に差し替えて、ウォッチチャンネル管理機能を完成させる

---

第 4 章で `ManageChannelsFunction` の骨格を作り、第 5 章で Workflow Builder との連携を構築し、第 6 章で Trigger による起動を整備しました。しかし肝心のデータはまだどこにも永続化されていません。チャンネルの追加・削除・一覧の各操作はスタブのメッセージを返すだけで、アプリを再起動すればすべてが消えてしまう状態です。

本章では Slack Platform が提供する組み込みデータベース「Datastore」を導入し、ユーザーが選択した「ウォッチチャンネル」を永続的に管理できるようにします。これは MyStats アプリの核となる機能です。どのチャンネルのメッセージを収集するかを制御できなければ、次章以降のメッセージ収集やエクスポートは実現できません。

---

## なぜ対象チャンネル管理が必要か

Slack ワークスペースには通常、数十から数百のチャンネルが存在します。しかしそのすべてがユーザーの「仕事の成果」に関係するわけではありません。

`#general` や `#random` のような全社チャンネルには雑談や全体連絡が流れます。`#times-xxx` のような分報チャンネルには個人のメモが投稿されます。これらを無差別に収集すると、活動データにノイズが大量に混入し、データの価値が著しく低下します。

MyStats が目指すのは「ユーザーが仕事に関係があると判断したチャンネル」のメッセージだけを収集することです。そのためにユーザー自身がウォッチ対象のチャンネルを選択し、その設定を永続的に保存する仕組みが必要です。

### 最大10チャンネルの制限

対象チャンネルの数に上限を設けるのは、単なる UI の制約ではありません。Slack API にはレートリミットがあり、`conversations.history`（メッセージ取得）API は Tier 3 に分類されます。1 分間あたりの呼び出し回数に制限があるため、チャンネル数が多すぎると収集処理がレートリミットに到達してしまいます。

本書では安全マージンを考慮して最大 10 チャンネルに制限します。この制限があることで、レートリミットの問題を回避しつつ、ユーザーに「本当に重要なチャンネルを厳選する」という行動を促す効果もあります。

| 観点 | 全チャンネル収集 | ウォッチチャンネル管理 |
|---|---|---|
| データ品質 | ノイズが多く分析しにくい | 仕事に関連するデータのみ |
| レートリミット | 容易に超過する | 10 件制限で安全 |
| ユーザー体験 | 制御不能 | 自分で選択・管理できる |
| ストレージ | 不必要に大量のデータ | 必要最小限 |

---

## Datastoreの仕組み

Slack Platform の Datastore は、アプリケーションに組み込まれた NoSQL データベースです。DynamoDB に似たスキーマ設計と式（expression）構文を採用しており、Slack がインフラをすべてホスティングしてくれます。つまり、開発者は自分でデータベースサーバーを立てたり、接続設定を管理したり、バックアップを取ったりする必要がありません。

### 主要な特徴

| 特徴 | 説明 |
|---|---|
| **NoSQL 型** | テーブルにスキーマを定義するが、RDB のようなリレーションや JOIN はない |
| **プライマリキー必須** | 各レコードは一意のキーで識別する |
| **DynamoDB 互換の式構文** | クエリに `expression` / `expression_attributes` / `expression_values` を使用 |
| **Slack ホスティング** | DB の構築・運用・スケーリングはすべて Slack 側で管理 |
| **環境分離** | `slack run`（開発）と `slack deploy`（本番）で完全に独立した Datastore |
| **Sandbox クォータ** | 開発環境: 10,000 writes / 40,000 reads per day |

### 環境分離の重要性

Datastore は開発環境と本番環境で完全に分離されています。`slack run` で起動したローカル開発サーバーが使用する Datastore と、`slack deploy` でデプロイした本番アプリが使用する Datastore は、まったく別のインスタンスです。

この分離があるおかげで、開発中にテストデータを自由に追加・削除しても、本番データには一切影響がありません。逆に言えば、ローカルで動作確認したデータは本番には引き継がれないため、本番デプロイ後はユーザーがあらためてチャンネルを登録する必要があります。

`slack run`（開発モード）と `slack deploy`（本番）はそれぞれ独立した Datastore インスタンスを使用します。データは完全に分離されており、一方の変更がもう一方に影響することはありません。

```
+----------------------+     +----------------------+
|   slack run (dev)    |     |  slack deploy (prod)  |
|                      |     |                       |
|  +----------------+  |     |  +----------------+   |
|  | Dev Datastore  |  |     |  | Prod Datastore |   |
|  | (for testing)  |  |     |  | (production)   |   |
|  +----------------+  |     |  +----------------+   |
+----------------------+     +----------------------+
        Fully isolated - no data sharing
```

### Sandboxクォータ

開発環境（Sandbox）には 1 日あたりの読み書き回数に制限があります。

| 操作 | 1 日あたりの上限 |
|---|---|
| Write（put / delete） | 10,000 回 |
| Read（get / query） | 40,000 回 |

通常の開発ではこのクォータに達することはまずありませんが、ループ処理でクエリを大量に発行する実装をデバッグしている場合などは注意が必要です。クォータに達すると API がエラーを返すようになり、日付が変わるまで復旧しません。

本番環境のクォータは有料ワークスペースのプランによって異なりますが、本書で扱う規模のアプリケーションでは問題にならないレベルです。

---

## DefineDatastoreの書き方

Datastore のスキーマ定義は `DefineDatastore` 関数を使って行います。Custom Function の `DefineFunction` と同様に、コードでスキーマを宣言的に定義する方式です。

### ファイルの作成

まず、`datastores` ディレクトリを作成し、その中にスキーマ定義ファイルを配置します。

```bash
mkdir -p datastores
```

以下が `WatchedChannelsDatastore` の完全な定義です。

```typescript
// datastores/watched_channels.ts
import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

const WatchedChannelsDatastore = DefineDatastore({
  name: "watched_channels",
  primary_key: "id",
  attributes: {
    id: { type: Schema.types.string },          // "{user_id}_{channel_id}"
    user_id: { type: Schema.types.string },
    channel_id: { type: Schema.types.string },
    channel_name: { type: Schema.types.string },
    added_at: { type: Schema.types.string },     // ISO 8601
  },
});

export default WatchedChannelsDatastore;
```

### 各プロパティの詳細

**`name` — Datastore の識別名**

`name` は Datastore を一意に識別する文字列です。CRUD 操作の際にこの名前を指定してアクセスします。英小文字・数字・アンダースコアで構成し、アプリ内で一意である必要があります。

```typescript
name: "watched_channels",
```

一度デプロイした Datastore の `name` を変更すると、既存のデータにアクセスできなくなります。Custom Function の `callback_id` と同様に、一度決めたら変更しないものと考えてください。

**`primary_key` — 一意キーの指定**

`primary_key` には `attributes` で定義した属性の中から 1 つを選択して指定します。この属性の値がレコードの一意識別子になります。

```typescript
primary_key: "id",
```

MyStats では `id` 属性に `{user_id}_{channel_id}` という複合キーのフォーマットを使用します。たとえば、ユーザー `U012AB3CD` がチャンネル `C034EF5GH` を登録した場合、`id` は `U012AB3CD_C034EF5GH` になります。

この複合キー方式には重要な利点があります。

| 利点 | 説明 |
|---|---|
| **重複防止** | 同じユーザーが同じチャンネルを二重登録しようとすると、既存レコードが上書きされるだけでエラーにならない |
| **直接アクセス** | `user_id` と `channel_id` が分かれば `get` で直接取得でき、クエリ不要 |
| **削除の簡便さ** | キーを組み立てるだけで `delete` を呼べる |

Slack Platform の Datastore は RDB のような複合プライマリキー（`PRIMARY KEY (user_id, channel_id)` のような構文）をサポートしていません。そのため、複数の属性を組み合わせた一意性が必要な場合は、このようにアプリケーション側でキーを結合する方式を採用します。

### watched_channels スキーマ一覧

以下に `watched_channels` テーブルの全属性をまとめます。

| 属性名 | 型 | 説明 |
|---|---|---|
| `id` (PK) | string | 複合主キー: `{user_id}_{channel_id}` |
| `user_id` | string | 登録したユーザーの Slack ID |
| `channel_id` | string | 監視対象チャンネルの Slack ID |
| `channel_name` | string | チャンネル名（表示用） |
| `added_at` | string | 登録日（YYYY-MM-DD） |

**`attributes` — 属性の定義**

`attributes` オブジェクトに各属性の名前と型を定義します。

```typescript
attributes: {
  id: { type: Schema.types.string },
  user_id: { type: Schema.types.string },
  channel_id: { type: Schema.types.string },
  channel_name: { type: Schema.types.string },
  added_at: { type: Schema.types.string },
},
```

ここで重要な注意点があります。Datastore の属性型には `Schema.types`（基本型）のみが使用可能です。Custom Function の入出力パラメータでは `Schema.slack.types.user_id` や `Schema.slack.types.channel_id` といった Slack 固有型を使えますが、Datastore ではこれらは使用できません。

| 使用可能な型 | 説明 |
|---|---|
| `Schema.types.string` | 文字列 |
| `Schema.types.number` | 数値（浮動小数点含む） |
| `Schema.types.boolean` | 真偽値 |
| `Schema.types.integer` | 整数 |

日付を格納する場合は `Schema.types.string` を使い、ISO 8601 の日付部分（例: `2026-03-05`）の文字列で保存します。`added_at` 属性がこのパターンに該当します。

### manifest.tsへの登録

Datastore を定義したら、`manifest.ts` に登録する必要があります。Manifest に含まれていない Datastore はデプロイ時にアプリに含まれず、CRUD 操作がエラーになります。

```typescript
// manifest.ts
import { Manifest } from "deno-slack-sdk/mod.ts";
import WatchedChannelsDatastore from "./datastores/watched_channels.ts";
// ... 他のインポート

export default Manifest({
  name: "MyStats",
  description: "Slack 振り返り Bot",
  icon: "assets/default_new_app_icon.png",
  datastores: [WatchedChannelsDatastore],
  workflows: [/* ... */],
  outgoingDomains: [],
  botScopes: [
    "commands",
    "chat:write",
    "channels:read",
    "groups:read",
    "datastore:read",
    "datastore:write",
  ],
});
```

`datastores` プロパティは配列形式で、アプリで使用するすべての Datastore を列挙します。複数の Datastore を定義する場合は、カンマ区切りで追加していきます。

`botScopes` に `channels:read` と `groups:read` を追加しているのは、`manage_channels_function` 内で `conversations.info` API を呼び出してチャンネル名を取得するためです。パブリックチャンネルの情報には `channels:read`、プライベートチャンネルの情報には `groups:read` が必要になります。

---

## CRUD操作

Datastore のデータ操作は、`client.apps.datastore` 名前空間のメソッドで行います。Custom Function のハンドラ内で `client` オブジェクトを使い、4 つの基本操作（Create / Read / Update / Delete）を実行します。

以降、各操作の構文と使い方を順番に解説します。

### put — 追加と更新

`put` は新しいレコードを作成するか、同じプライマリキーのレコードが既に存在する場合は上書き更新します。RDB の `INSERT ... ON CONFLICT UPDATE` に相当する動作です。

```typescript
const putResult = await client.apps.datastore.put({
  datastore: "watched_channels",
  item: {
    id: `${userId}_${channelId}`,
    user_id: userId,
    channel_id: channelId,
    channel_name: channelName,
    added_at: new Date().toISOString(),
  },
});

if (!putResult.ok) {
  console.error(`Datastore put failed: ${putResult.error}`);
}
```

`datastore` プロパティには `DefineDatastore` で定義した `name` を文字列で指定します。`item` オブジェクトには `attributes` で定義した属性の値を設定します。`primary_key` に指定した属性（この場合 `id`）は必須です。

`put` の「上書き」動作は、MyStats のウォッチチャンネル管理において有効に機能します。ユーザーが既に登録済みのチャンネルを再度追加した場合、エラーにはならず `added_at` が更新されるだけです。

### query — 条件検索

`query` は条件に合致する複数のレコードを検索して返します。Datastore の中で最も頻繁に使用する操作です。

```typescript
const result = await client.apps.datastore.query({
  datastore: "watched_channels",
  expression: "#uid = :uid",
  expression_attributes: { "#uid": "user_id" },
  expression_values: { ":uid": userId },
});

if (result.ok) {
  console.log(`Found ${result.items.length} channels`);
  for (const item of result.items) {
    console.log(`  #${item.channel_name}`);
  }
}
```

#### expression構文の詳細

`query` の条件指定には DynamoDB 互換の expression 構文を使います。この構文は 3 つの要素で構成されます。

| 要素 | プレフィックス | 説明 | 例 |
|---|---|---|---|
| `expression` | ― | 条件式本体 | `"#uid = :uid"` |
| `expression_attributes` | `#` | 属性名のプレースホルダー | `{ "#uid": "user_id" }` |
| `expression_values` | `:` | 値のプレースホルダー | `{ ":uid": "U012AB3CD" }` |

なぜ属性名を直接 expression に書かず、プレースホルダーを使うのでしょうか。これは DynamoDB の設計に由来します。属性名が DynamoDB の予約語（`name`、`status`、`count` など）と衝突する可能性があるため、常にプレースホルダーを介してアクセスする仕組みになっています。

`expression` では以下の比較演算子を使用できます。

| 演算子 | 説明 | 例 |
|---|---|---|
| `=` | 等しい | `#uid = :uid` |
| `<>` | 等しくない | `#status <> :inactive` |
| `<` | より小さい | `#count < :limit` |
| `>` | より大きい | `#count > :min` |
| `<=` | 以下 | `#count <= :max` |
| `>=` | 以上 | `#count >= :threshold` |

また、`AND` と `OR` で複数の条件を組み合わせることもできます。

```typescript
// 複数条件の例（AND）
const result = await client.apps.datastore.query({
  datastore: "watched_channels",
  expression: "#uid = :uid AND #cname = :cname",
  expression_attributes: { "#uid": "user_id", "#cname": "channel_name" },
  expression_values: { ":uid": userId, ":cname": "general" },
});
```

条件を指定しない場合（`expression` を省略）は、Datastore 内の全レコードが返されます。開発中のデバッグには便利ですが、本番環境でレコード数が多い場合はパフォーマンスに注意してください。

#### queryの戻り値

`query` の戻り値は以下の構造を持ちます。

```typescript
{
  ok: boolean;               // 成功したかどうか
  items: Array<{             // マッチしたレコードの配列
    id: string;
    user_id: string;
    channel_id: string;
    channel_name: string;
    added_at: string;
  }>;
  error?: string;            // エラー時のメッセージ
}
```

`items` は常に配列で返されます。マッチするレコードがない場合は空配列（`[]`）になります。エラーが発生した場合は `ok` が `false` になり、`error` にメッセージが格納されます。

### get — 1件取得

`get` はプライマリキーを指定して 1 件のレコードを取得します。キーが分かっている場合は `query` よりも高速で効率的です。

```typescript
const result = await client.apps.datastore.get({
  datastore: "watched_channels",
  id: `${userId}_${channelId}`,
});

if (result.ok && result.item) {
  console.log(`Channel: #${result.item.channel_name}`);
  console.log(`Added at: ${result.item.added_at}`);
}
```

`get` の `id` プロパティには、`primary_key` に指定した属性の値を渡します。指定したキーのレコードが存在しない場合、`result.ok` は `true` ですが `result.item` が `undefined` になる点に注意してください。エラー（`ok: false`）とレコード未発見（`ok: true` / `item: undefined`）は区別して処理する必要があります。

### delete — 削除

`delete` はプライマリキーを指定してレコードを削除します。

```typescript
const deleteResult = await client.apps.datastore.delete({
  datastore: "watched_channels",
  id: `${userId}_${channelId}`,
});

if (!deleteResult.ok) {
  console.error(`Delete failed: ${deleteResult.error}`);
}
```

`delete` は指定したキーのレコードが存在しない場合でもエラーにはなりません（冪等性）。つまり、同じ `delete` 操作を何度実行しても結果は同じです。

### CRUD操作のまとめ

| 操作 | メソッド | 用途 | キー指定 |
|---|---|---|---|
| **追加/更新** | `client.apps.datastore.put` | レコードの作成・上書き | `item` 内に `primary_key` を含める |
| **条件検索** | `client.apps.datastore.query` | 条件に合うレコードを複数取得 | `expression` で条件指定 |
| **1件取得** | `client.apps.datastore.get` | プライマリキーで直接取得 | `id` にキー値を指定 |
| **削除** | `client.apps.datastore.delete` | レコードの削除 | `id` にキー値を指定 |

すべての操作は非同期（`async/await`）で実行され、戻り値には必ず `ok` プロパティが含まれます。操作後は `ok` を確認し、`false` の場合はエラーハンドリングを行うことを習慣にしてください。

---

## CLIでのDatastore操作

Slack CLI には Datastore を直接操作するコマンドが用意されています。開発中のデータ確認やデバッグに非常に便利です。

### 全件取得

```bash
slack datastore query '{"datastore": "watched_channels"}'
```

`expression` を省略すると、Datastore 内のすべてのレコードが返されます。出力は JSON 形式で、各レコードの全属性が表示されます。

```json
{
  "datastore": "watched_channels",
  "items": [
    {
      "id": "U012AB3CD_C034EF5GH",
      "user_id": "U012AB3CD",
      "channel_id": "C034EF5GH",
      "channel_name": "project-alpha",
      "added_at": "2026-03-05T09:30:00.000Z"
    },
    {
      "id": "U012AB3CD_C056IJ7KL",
      "user_id": "U012AB3CD",
      "channel_id": "C056IJ7KL",
      "channel_name": "dev-team",
      "added_at": "2026-03-05T09:31:00.000Z"
    }
  ]
}
```

### 条件付きクエリ

```bash
slack datastore query '{"datastore": "watched_channels", "expression": "user_id = :uid", "expression_values": {":uid": "U012AB3CD"}}'
```

CLI からの `query` でも expression 構文が使えます。ただし CLI の場合、`expression_attributes`（`#` プレフィックスのプレースホルダー）は省略可能で、属性名を直接 expression に記述できます。これは CLI が内部で属性名を自動的にエスケープしてくれるためです。

### 1件取得

```bash
slack datastore get '{"datastore": "watched_channels", "id": "U012AB3CD_C034EF5GH"}'
```

プライマリキーを指定して特定のレコードを取得します。レコードが存在すれば全属性が JSON で表示されます。

### データの削除

```bash
slack datastore delete '{"datastore": "watched_channels", "id": "U012AB3CD_C034EF5GH"}'
```

テストデータをクリーンアップしたい場合に使用します。

### CLIデバッグのコツ

開発中は以下のような流れで Datastore の動作を確認すると効率的です。

1. `slack run` でローカル開発サーバーを起動
2. Trigger を使ってチャンネルを追加
3. CLI で `slack datastore query` を実行してデータが正しく保存されたか確認
4. 問題があればコードを修正し、再度操作
5. テストデータが溜まったら `slack datastore delete` でクリーンアップ

CLI の `query` コマンドは `slack run` で起動した開発環境の Datastore に対して実行されます。本番環境の Datastore を操作する場合は、CLI がデプロイ済みアプリを参照するように選択する必要があります。

---

## manage_channels_functionの完全実装

ここからが本章の核心です。第 4 章で作成したスタブ実装を、Datastore を使った完全な CRUD 処理に差し替えます。

第 4 章のスタブでは、各操作で固定のメッセージを返すだけでした。

```typescript
// 第 4 章のスタブ実装（抜粋）
case "add":
  return { outputs: { message: "チャンネルを追加しました（スタブ）" } };
case "remove":
  return { outputs: { message: "チャンネルを削除しました（スタブ）" } };
case "list":
  return { outputs: { message: "チャンネル一覧（スタブ）" } };
```

これを以下の完全な実装に差し替えます。`functions/manage_channels.ts` を開き、ファイル全体を以下のコードで置き換えてください。

> 📁 完全なコードは `functions/manage_channels.ts` を参照してください。

```typescript
// functions/manage_channels.ts — 完全実装の要点

const MAX_CHANNELS = 10;

// 共通クエリ: ユーザーのウォッチチャンネル一覧を取得
async function queryUserChannels(client: any, userId: string) {
  return await client.apps.datastore.query({
    datastore: WatchedChannelsDatastore.name,
    expression: "#uid = :uid",
    expression_attributes: { "#uid": "user_id" },
    expression_values: { ":uid": userId },
  });
}

// add / remove / list を独立した関数に分割
async function handleAdd(client, userId, targetChannelId?): Promise<Output> {
  // 1. バリデーション → 2. 上限チェック → 3. チャンネル名取得 → 4. put
  // ...
}
async function handleRemove(client, userId, targetChannelId?): Promise<Output> { /* ... */ }
async function handleList(client, userId): Promise<Output> { /* ... */ }

// メインハンドラはディスパッチのみ
export default SlackFunction(ManageChannelsFunction,
  async ({ inputs, client }) => {
    if (operation === "add") return handleAdd(client, user_id, target_channel_id);
    if (operation === "remove") return handleRemove(client, user_id, target_channel_id);
    if (operation === "list") return handleList(client, user_id);
    return { outputs: { message: `不明な操作です: ${operation}` } };
  },
);
```

### コードの詳細解説

ここからは、実装の各部分を詳しく解説していきます。

#### 全体構成 — ハンドラ関数の分離

スタブ版では `switch` 文で全操作を 1 つの関数に詰め込んでいましたが、完全版では `handleAdd()`、`handleRemove()`、`handleList()` の 3 つの独立した関数に分割しています。メインハンドラはディスパッチのみを行うシンプルな構造です。この分割により、各操作のロジックが独立してテスト可能になり、関数ごとの責務が明確になります。

#### queryUserChannels — 共通クエリの抽出

`add` と `list` の両方で「ユーザーのウォッチチャンネル一覧を取得する」という同じクエリが必要です。このクエリを `queryUserChannels()` ヘルパー関数として抽出し、パラメータの書き間違いやメンテナンス時の修正漏れを防いでいます。

#### message_formatter — 表示層の分離

ユーザーに表示するメッセージの組み立ては `utils/message_formatter.ts` に集約しています。メッセージの文面を変更したい場合、`manage_channels.ts` のビジネスロジックに触れる必要がありません。

#### DefineFunction — 入出力の変更点

第 4 章のスタブでは `input_parameters` に `user_id` と `operation` だけを定義していましたが、完全版では `target_channel_id` を追加しています。

```typescript
input_parameters: {
  properties: {
    user_id: { type: Schema.slack.types.user_id },
    operation: { type: Schema.types.string },
    target_channel_id: { type: Schema.slack.types.channel_id },
  },
  required: ["user_id", "operation"],
},
```

`target_channel_id` は `required` に含まれていません。これは意図的な設計です。`list` 操作ではチャンネルの指定が不要なため、オプショナルパラメータとして定義しています。`add` と `remove` では必要なので、ハンドラ内で個別にバリデーションを行います。

型に `Schema.slack.types.channel_id` を使用しているのも重要です。Workflow Builder のフォームでこのパラメータを入力する際に、チャンネル選択ピッカーが自動的に表示されます。

#### MAX_CHANNELS定数

```typescript
const MAX_CHANNELS = 10;
```

チャンネル数の上限を定数として定義しています。マジックナンバーを避け、上限を変更する場合にこの 1 箇所だけを修正すればよいようにしています。

将来的にプランに応じて上限を変えたい場合は、この定数を設定値に切り替えることもできます。現時点ではシンプルに定数として十分です。

#### add操作の処理フロー

`add` 操作は以下の 4 つのステップで構成されています。

```
1. バリデーション（channel_id の存在チェック）
    ↓
2. 上限チェック（既存レコード数を query で取得）
    ↓
3. チャンネル名の取得（conversations.info API）
    ↓
4. レコードの保存（Datastore put）
```

**ステップ 1: バリデーション**

```typescript
if (!target_channel_id) {
  return { outputs: { message: "チャンネルを選択してください。" } };
}
```

`target_channel_id` はオプショナルパラメータなので、未指定の場合があり得ます。この場合は `error` ではなく `outputs` でメッセージを返しています。第 4 章で学んだ「`error` リターン（Workflow 停止）と `outputs` エラーメッセージ（Workflow 継続）」の使い分けです。ユーザーの入力ミスは Workflow を停止させるほどの重大エラーではないため、`outputs` で穏やかにフィードバックします。

**ステップ 2: 上限チェック**

```typescript
const existing = await queryUserChannels(client, userId);
if (!existing.ok) {
  return {
    outputs: {
      message: `データストアの読み取りに失敗しました: ${existing.error}`,
    },
  };
}

if (existing.items.length >= MAX_CHANNELS) {
  return {
    outputs: { message: formatChannelLimitError(existing.items.length) },
  };
}
```

前述の `queryUserChannels()` を使って現在のユーザーが登録済みの全チャンネルを取得し、件数が上限に達していないかを確認します。上限超過時のメッセージは `formatChannelLimitError()` で生成します。

さらに、同じチャンネルの重複登録もチェックしています。

```typescript
const id = `${userId}_${targetChannelId}`;
if (existing.items.some((item: any) => item.id === id)) {
  return {
    outputs: {
      message: "このチャンネルは既にウォッチ対象に登録されています。",
    },
  };
}
```

**ステップ 3: チャンネル名の取得**

```typescript
const channelInfo = await client.conversations.info({
  channel: targetChannelId,
});
if (!channelInfo.ok) {
  return {
    outputs: {
      message: `チャンネル情報の取得に失敗しました: ${channelInfo.error}`,
    },
  };
}
const channelName = channelInfo.channel?.name ?? targetChannelId;
```

`conversations.info` API を呼び出してチャンネル名を取得します。なぜチャンネル ID だけでなくチャンネル名も保存するのでしょうか。理由は 2 つあります。

1. **表示の効率化**: `list` 操作でチャンネル一覧を表示する際に、毎回 `conversations.info` を呼び出す必要がなくなる
2. **レートリミットの節約**: 一覧表示のたびにチャンネル数分の API 呼び出しが発生することを防ぐ

`info.channel?.name ?? target_channel_id` というフォールバックは、万が一チャンネル名が取得できなかった場合にチャンネル ID をそのまま使用する安全策です。

**ステップ 4: レコードの保存**

```typescript
const putResp = await client.apps.datastore.put({
  datastore: WatchedChannelsDatastore.name,
  item: {
    id,
    user_id: userId,
    channel_id: targetChannelId,
    channel_name: channelName,
    added_at: new Date().toISOString().split("T")[0],
  },
});
```

複合キー `{userId}_{targetChannelId}` を `id` として設定し、`put` で保存します。`added_at` には `new Date().toISOString().split("T")[0]` で日付部分（`YYYY-MM-DD`）のみを格納します。一覧表示時の登録日として使用します。

保存成功時のメッセージは `formatChannelAdded()` で生成します。

```typescript
return {
  outputs: {
    message: formatChannelAdded(channelName, existing.items.length + 1),
  },
};
```

`formatChannelAdded()` のメッセージには、対象チャンネルで `/invite @MyStats` を実行するよう案内が含まれています。`conversations.history` API は Bot がチャンネルに参加していないと `not_in_channel` エラーを返すため、データ収集前に Bot の招待が必須です（詳しくは第 12 章 Tip 5 を参照）。

#### handleRemove — 削除操作

`handleRemove` は複合キーを組み立てて `delete` を呼びます。前述のとおり、`delete` は冪等な操作なので、既に削除済みのチャンネルを再度削除しようとしてもエラーにはなりません。削除後に `queryUserChannels()` で残りの件数を取得し、`formatChannelRemoved()` でメッセージを生成しています。

#### handleList — 一覧表示

`handleList` は `target_channel_id` を必要としません。`queryUserChannels()` でユーザーに紐づく全レコードを取得し、`formatChannelList()` で整形して返します。メッセージの組み立てを `message_formatter.ts` に委譲しているため、ハンドラ自体は非常にシンプルです。

#### エラーハンドリングの方針

本実装では、第 4 章で学んだエラーハンドリングの 2 つのパターンを実践しています。

| 状況 | リターン方式 | 理由 |
|---|---|---|
| Datastore 操作の失敗 | `{ error: "..." }` | システムエラーのため Workflow を停止 |
| チャンネル未選択 | `{ outputs: { message: "..." } }` | ユーザーの入力ミスのため穏やかに通知 |
| 上限超過 | `{ outputs: { message: "..." } }` | 正常な制御フローの一部 |
| チャンネル情報取得失敗 | `{ outputs: { message: "..." } }` | ユーザーに再試行を促す |
| 不明な操作 | `{ error: "..." }` | 実装バグの可能性のため Workflow を停止 |

`error` リターンは Workflow 全体を停止させる強い手段です。使いどころを間違えると、ユーザーのちょっとした操作ミスで Workflow が異常終了してしまいます。一方、`outputs` でのエラーメッセージは Workflow を継続させるため、後続のステップ（メッセージ送信など）が正常に動作してユーザーにフィードバックが届きます。

---

## manifest.tsの更新

Datastore と新しい botScopes を `manifest.ts` に反映します。以下の変更を加えてください。

> 📁 完全なコードは `manifest.ts` を参照してください。

```typescript
// manifest.ts — Datastore 関連の追加部分
export default Manifest({
  // ...
  datastores: [WatchedChannelsDatastore],   // ← 追加
  botScopes: [
    // ... 既存のスコープに加えて
    "channels:read",    // ← 追加: conversations.info（パブリック）
    "groups:read",      // ← 追加: conversations.info（プライベート）
    "datastore:read",   // ← 追加
    "datastore:write",  // ← 追加
  ],
});
```

変更点は 3 つです。

| 変更 | 説明 |
|---|---|
| `WatchedChannelsDatastore` のインポート | Datastore 定義を読み込む |
| `datastores` プロパティの追加 | アプリが使用する Datastore を宣言 |
| `botScopes` に `channels:read` / `groups:read` 追加 | `conversations.info` API に必要な権限 |

`datastores` を追加すると、次回の `slack run` または `slack deploy` 時に Slack Platform が Datastore のプロビジョニングを自動的に行います。手動でテーブルを作成する必要はありません。

Scope の追加について補足します。`slack run` で開発中にスコープを変更した場合、アプリの再インストールを求められることがあります。その場合は CLI の指示に従って再インストールしてください。権限が不足した状態で `conversations.info` を呼び出すと `missing_scope` エラーが返されます。

---

## 動作確認

実装が完了したら、実際に動作を確認しましょう。以下の手順で段階的に検証していきます。

### ステップ 1: ローカル開発サーバーの起動

```bash
slack run
```

起動時に Datastore のスキーマが反映され、`watched_channels` テーブルが自動的に作成されます。初回起動時やスコープ変更時にはアプリの再インストールを促されることがあるので、その場合は指示に従ってください。

### ステップ 2: チャンネルの追加

Link Trigger の URL をチャンネルに貼り付けてクリックします。表示されるフォームで以下を操作します。

1. 操作で「追加」を選択
2. チャンネル選択ピッカーで対象チャンネルを選択
3. 送信

成功すると、Bot からの DM で以下のようなメッセージが届きます。

```
#project-alpha をウォッチチャンネルに追加しました。
```

### ステップ 3: CLIでデータを確認

別のターミナルを開き、Datastore の中身を確認します。

```bash
slack datastore query '{"datastore": "watched_channels"}'
```

正しく保存されていれば、以下のような JSON が出力されます。

```json
{
  "datastore": "watched_channels",
  "items": [
    {
      "id": "U012AB3CD_C034EF5GH",
      "user_id": "U012AB3CD",
      "channel_id": "C034EF5GH",
      "channel_name": "project-alpha",
      "added_at": "2026-03-05T09:30:00.000Z"
    }
  ]
}
```

### ステップ 4: 一覧の確認

Trigger から再度フォームを開き、操作で「一覧」を選択して送信します。

```
ウォッチチャンネル一覧（1/10件）:
1. #project-alpha
```

複数のチャンネルを追加してから一覧を確認すると、番号付きリストですべてのチャンネルが表示されます。

### ステップ 5: 上限チェックの確認

10 件のチャンネルを追加した状態で、さらに 11 件目を追加してみます。

```
ウォッチチャンネルは最大10件までです。現在10件登録済みです。
```

上限に達している旨のメッセージが返され、11 件目は保存されません。

### ステップ 6: チャンネルの削除

フォームで「削除」を選択し、削除対象のチャンネルを選択して送信します。

```
チャンネルをウォッチリストから削除しました。
```

削除後に一覧を確認して、対象チャンネルが消えていることを確認してください。

### トラブルシューティング

動作確認中に問題が発生した場合は、以下の表を参考に原因を特定してください。

| 症状 | 考えられる原因 | 対処法 |
|---|---|---|
| `datastore_error` が返される | `manifest.ts` に `datastores` が未登録 | `datastores: [WatchedChannelsDatastore]` を確認 |
| `missing_scope` エラー | `botScopes` が不足 | `channels:read`, `groups:read` を追加し、アプリを再インストール |
| チャンネル名が `undefined` | `conversations.info` の権限不足 | `channels:read`（パブリック）/ `groups:read`（プライベート）を確認 |
| `query` の結果が常に空 | expression 構文のミス | `expression_attributes` と `expression_values` の `#` / `:` プレフィックスを確認 |
| CLI の `datastore query` がエラー | JSON の構文エラー | シングルクォートとダブルクォートの使い分けを確認 |

---

## collection_jobs テーブル（プレビュー）

第 10 章で実装する非同期ジョブキューは、`collection_jobs` という Datastore テーブルを使用します。ここでは参考としてスキーマをプレビューします。

| 属性名 | 型 | 説明 |
|---|---|---|
| `job_id` (PK) | string | ジョブ ID: `{user_id}_{timestamp}` |
| `user_id` | string | 依頼ユーザーの Slack ID |
| `status` | string | ジョブステータス（pending / collecting / exporting / completed / failed） |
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

`watched_channels` と同様に `DefineDatastore` で定義しますが、こちらはステータス管理やページネーション情報など、より多くのフィールドを持つ複雑なテーブルです。

---

## まとめ

本章では Slack Platform の Datastore を学び、MyStats アプリの中核機能であるウォッチチャンネル管理を完成させました。

| トピック | 学んだこと |
|---|---|
| Datastore の基礎 | Slack Platform 組み込みの NoSQL データベース。環境分離、Sandbox クォータ |
| DefineDatastore | `name` / `primary_key` / `attributes` によるスキーマ定義。`Schema.types` のみ使用可能 |
| 複合キー設計 | `{user_id}_{channel_id}` 形式で重複防止と直接アクセスを両立 |
| CRUD 操作 | `put`（追加/更新）/ `query`（条件検索）/ `get`（1件取得）/ `delete`（削除） |
| expression 構文 | `#` で属性名、`:` で値をプレースホルダー指定。DynamoDB 互換 |
| CLI デバッグ | `slack datastore query` / `get` / `delete` でデータを直接操作 |
| 完全実装 | `ManageChannelsFunction` の add / remove / list + 10 件上限チェック |

本章で完成した構成は以下のとおりです。

```
mystats-app/
├── datastores/
│   └── watched_channels.ts    ← 【新規】Datastore スキーマ定義
├── functions/
│   └── manage_channels.ts     ← 【更新】スタブ → 完全実装
├── workflows/
│   └── channel_manage_workflow.ts
├── triggers/
│   └── mystats_trigger.ts
└── manifest.ts                ← 【更新】datastores + botScopes 追加
```

これでユーザーは Slack のフォームからチャンネルを選択して登録し、一覧を確認し、不要なチャンネルを削除できるようになりました。データは Datastore に永続化されるため、アプリを再起動しても設定は保持されます。

次章（第 8 章）では、ここで管理しているウォッチチャンネルから実際にメッセージを収集する機能を実装します。`conversations.history` API を使ったメッセージの取得と、レートリミットを考慮した段階的な収集処理を構築していきます。ウォッチチャンネル管理という土台が整ったことで、いよいよ MyStats の本来の目的である「活動データの収集」に取り組めます。
