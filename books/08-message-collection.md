# メッセージ収集機能の実装

**目的**: `conversations.history` API を使ったメッセージ取得の仕組みを理解し、活動データの抽出ロジック・期間解決ユーティリティ・収集ジョブの初期化処理を実装する

---

ここまでの章で、MyStats アプリの基盤となる Function・Workflow・Trigger・Datastore を一通り学びました。本章からは、いよいよアプリの中核であるデータ収集機能の実装に入ります。

メッセージ収集とは、ユーザーが登録したウォッチチャンネルから Slack API を通じてメッセージ履歴を取得し、そこから「自分がどれだけ発言したか」「誰からメンションされたか」「どのリアクションが多かったか」といった活動データを抽出する処理です。一見シンプルに思えますが、Slack Platform 特有のレートリミット制約と Function のタイムアウト制限が設計に大きな影響を与えます。

本章では、収集の全体像を把握したうえで、API の使い方、スコープ設計、データ抽出ロジック、期間解決ユーティリティ、そして収集ジョブの初期化処理までを実装します。なお、ジョブキューによる非同期処理の仕組みは第 10 章で扱うため、本章では「収集を開始するところまで」を対象範囲とします。

---

## 収集の全体像

最初に、MyStats が収集するデータの全体像を整理します。ユーザーの Slack 活動を多角的に可視化するために、以下の 6 種類のデータを収集対象とします。

| データ種別 | 説明 | 実装難易度 |
|---|---|---|
| 自分の発言 | 対象チャンネルでの自分のメッセージ | 低 |
| メンション | 自分が `@` メンションされたメッセージ | 低 |
| リアクション | 自分が付けた / もらったリアクション集計 | 低 |
| スレッド参加 | 自分が返信したスレッドの一覧 | 中 |
| チャンネル別活動量 | どのチャンネルで何件発言したかの分布 | 低 |
| 共有ファイル | 自分がアップロードしたファイルのリスト | 低 |

これらのデータはすべて `conversations.history` API のレスポンスから抽出できます。追加の API コールを最小限に抑えることで、レートリミットの消費を節約する設計です。

### データ収集の全体フロー

以下のシーケンス図は、ユーザーがリンクをクリックして収集を開始してから、ジョブレコードが作成されるまでの流れを示しています。collect_trigger がワークフローを起動し、フォーム入力 → StartCollectionFunction → Datastore 書き込み → 進捗 DM 送信と進みます。実際のデータ収集は第 10 章で実装するジョブプロセッサが担当します。

```mermaid
sequenceDiagram
    autonumber
    actor User as User
    participant CT as collect_trigger
    participant CW as collect_workflow
    participant OF as OpenForm
    participant SC as StartCollectionFunction
    participant DS as collection_jobs Datastore
    participant WC as watched_channels Datastore

    User->>CT: Click link
    CT->>CW: Invoke workflow
    CW->>OF: Show period selection form
    User->>OF: Select period and submit
    OF->>SC: Pass period and user_id
    SC->>WC: Get user's registered channels
    WC-->>SC: Return channel list
    SC->>DS: Create job record (PENDING)
    SC->>User: Post progress message to DM
    SC->>DS: Save progress message ts
    SC-->>CW: Return result
    CW->>User: Send confirmation DM
```

### 収集しないもの

プライバシーと技術的制約の両面から、以下のデータは収集対象外とします。

**DM（ダイレクトメッセージ）**: DM は個人間のやり取りであり、活動統計の目的に適しません。また、DM の履歴取得には `im:history` スコープが必要ですが、MyStats のユースケースでは過剰な権限要求となります。

**他者の活動データ**: MyStats は「自分の活動」を可視化するアプリです。他のユーザーの発言数やリアクション傾向を追跡することは、プライバシーの観点から意図的に除外しています。メッセージ本文は自分の発言のみを記録し、他者のメッセージからはメンションやリアクションといったメタ情報のみを抽出します。

**ブックマーク**: Slack のブックマーク機能は API での取得が制限されており、また活動データとしての価値が限定的であるため、対象外としています。

この設計方針は、「必要最小限のデータを、必要最小限の権限で収集する」という原則に基づいています。過剰なデータ収集はユーザーの信頼を損なうだけでなく、API コール数の増加によるレートリミット消費にも直結します。

---

## conversations.history API

メッセージ収集の中心となるのが `conversations.history` API です。この API はチャンネルのメッセージ履歴を時系列で取得するもので、Slack API の中でも最も基本的かつ頻繁に使用されるエンドポイントの一つです。

### パラメータ

`conversations.history` に渡す主要なパラメータは以下の通りです。

| パラメータ | 型 | 説明 |
|---|---|---|
| `channel` | `string` | チャンネル ID |
| `oldest` | `string` | 取得開始（Unix タイムスタンプ） |
| `latest` | `string` | 取得終了（Unix タイムスタンプ） |
| `limit` | `number` | 1 回の取得件数（最大: 通常 1000、非 Marketplace アプリ: 15） |
| `cursor` | `string` | ページネーションカーソル |

`oldest` と `latest` は Unix タイムスタンプを文字列として指定します。例えば `"1709596800"` は 2024 年 3 月 5 日 0:00:00 UTC を表します。小数点以下を含めることも可能で、`"1709596800.000000"` のようにマイクロ秒精度まで指定できます。

`limit` パラメータには特に注意が必要です。Slack Marketplace に公開されたアプリでは最大 1000 件を指定できますが、非 Marketplace アプリ（MyStats のようなカスタムアプリ）では **最大 15 件** に制限されています。この制限は Slack Platform の公正な利用を保つためのものですが、大量のメッセージを取得する際に多数の API コールが必要になることを意味します。

`cursor` はページネーションに使用します。1 回の API コールで取得しきれないメッセージがある場合、レスポンスに `response_metadata.next_cursor` が含まれます。この値を次のリクエストの `cursor` パラメータに渡すことで、続きのメッセージを取得できます。

### レスポンス構造

API のレスポンスは以下の構造を持ちます。

```typescript
interface HistoryResponse {
  ok: boolean;
  messages: Message[];
  has_more: boolean;
  response_metadata?: { next_cursor: string };
}
```

`ok` が `true` であれば正常なレスポンスです。`messages` 配列にはメッセージオブジェクトが新しい順に格納されます。`has_more` が `true` の場合、まだ取得していないメッセージが残っていることを示し、`response_metadata.next_cursor` にページネーション用のカーソルが含まれます。

各メッセージオブジェクトの主要なプロパティを以下に示します。

| プロパティ | 型 | 説明 |
|---|---|---|
| `type` | `string` | 常に `"message"` |
| `user` | `string` | 投稿者のユーザー ID |
| `text` | `string` | メッセージ本文 |
| `ts` | `string` | タイムスタンプ（メッセージの一意識別子としても機能） |
| `subtype` | `string \| undefined` | メッセージのサブタイプ（通常のメッセージには存在しない） |
| `thread_ts` | `string \| undefined` | スレッドの親メッセージのタイムスタンプ |
| `reply_users` | `string[] \| undefined` | スレッドに返信したユーザーの ID 一覧 |
| `reactions` | `Reaction[] \| undefined` | メッセージに付けられたリアクションの一覧 |
| `files` | `File[] \| undefined` | 添付ファイルの一覧 |

`ts`（タイムスタンプ）は Slack のメッセージシステムにおいて特殊な役割を果たします。`"1709596800.123456"` のような形式で、Unix タイムスタンプにマイクロ秒のサフィックスを付加したものです。この値はチャンネル内で一意であり、メッセージの識別子として使用されます。スレッドの親メッセージを参照する `thread_ts` や、ページネーションの `oldest` / `latest` パラメータにもこの形式が使われます。

### Slack Platformでの呼び出し方

Slack Platform の Function 内では、`client` オブジェクトを通じて API を呼び出します。

```typescript
const result = await client.conversations.history({
  channel: channelId,
  oldest: String(fromTimestamp),
  latest: String(toTimestamp),
  limit: 15,
  cursor: nextCursor || undefined,
});
```

`client.conversations.history` は Slack SDK が提供する型付きメソッドです。パラメータオブジェクトを渡すと、レスポンスが返ります。`ok` プロパティで成否を判定し、失敗時は `error` プロパティにエラーメッセージが格納されます。

---

## スコープ設計

`conversations.history` API を利用するには、アプリのマニフェストに適切なスコープ（権限）を設定する必要があります。MyStats が必要とするスコープの全体像を以下に示します。

| スコープ | 用途 | 必須度 |
|---|---|---|
| `channels:history` | パブリックチャンネルの履歴取得 | 必須 |
| `groups:history` | プライベートチャンネルの履歴取得 | 推奨 |
| `channels:read` | チャンネル名の解決 | 必須 |
| `groups:read` | プライベートチャンネル名の解決 | 推奨 |
| `chat:write` | 進捗・完了メッセージの DM 投稿 | 必須 |
| `files:write` | ファイルアップロード | 必須 |
| `users:read` | ユーザー情報取得（表示名） | 推奨 |

### スコープの分類

**必須スコープ** は、MyStats の基本機能を動作させるために不可欠な権限です。`channels:history` がなければパブリックチャンネルからメッセージを取得できず、`channels:read` がなければチャンネル ID からチャンネル名を解決できません。`chat:write` は収集の進捗状況や完了通知をユーザーに DM で送るために必要です。`files:write` は JSON エクスポートファイルのアップロードに使用します（第 9 章で実装）。

**推奨スコープ** は、より豊かな機能を提供するために強く推奨される権限です。`groups:history` と `groups:read` はプライベートチャンネルに対応するためのスコープです。MyStats をプライベートチャンネルでも利用可能にするには、これらのスコープが必要です。`users:read` はユーザー ID から表示名を解決するためのスコープで、エクスポートデータの可読性向上に寄与します。

### マニフェストへの設定

スコープは `manifest.ts` の `botScopes` プロパティに設定します。

```typescript
// manifest.ts（スコープ設定部分のみ抜粋）
export default Manifest({
  name: "MyStats",
  description: "Slack 振り返り Bot",
  icon: "assets/default_new_app_icon.png",
  botScopes: [
    "commands",
    "chat:write",
    "chat:write.public",
    "channels:history",
    "channels:read",
    "groups:history",
    "groups:read",
    "datastore:read",
    "datastore:write",
    "files:write",
    "users:read",
  ],
  // ...
});
```

スコープの変更はアプリの再インストールを必要とする場合があります。開発時には最初から必要なスコープをすべて含めておくことで、途中での再インストールを避けられます。`slack run` によるローカル開発ではスコープの変更が自動的に反映されますが、`slack deploy` による本番環境ではワークスペース管理者の承認が必要になることがあります。

### スコープと conversations.history の関係

`conversations.history` API が動作するには、対象チャンネルの種類に応じた `history` スコープが必要です。

| チャンネル種類 | 必要なスコープ | 備考 |
|---|---|---|
| パブリックチャンネル | `channels:history` | アプリがチャンネルに参加している必要がある |
| プライベートチャンネル | `groups:history` | アプリがチャンネルに招待されている必要がある |
| DM | `im:history` | MyStats では使用しない |

重要な点として、スコープがあるだけでは不十分です。アプリ（Bot ユーザー）が対象チャンネルに参加（Join）している必要があります。パブリックチャンネルの場合は `conversations.join` API で参加でき、プライベートチャンネルの場合はチャンネルのメンバーがアプリを招待する必要があります。MyStats では、ウォッチチャンネルの登録時にアプリがそのチャンネルに参加しているかを確認し、未参加であれば参加を試みる設計にしています。

---

## 活動データ抽出ロジック

`conversations.history` で取得したメッセージ配列から、6 種類の活動データを抽出するロジックを実装します。このロジックは `utils/stats_aggregator.ts` に配置し、チャンネルごとに呼び出す純粋な集計関数として設計します。

### データ構造の定義

まず、集計結果を格納するインターフェースを定義します。

```typescript
// utils/stats_aggregator.ts

/** メッセージの詳細情報（エクスポート用） */
export interface MessageDetail {
  ts: string;
  channel_id: string;
  channel_name: string;
  text_preview: string;
  is_thread_reply: boolean;
  has_file: boolean;
  datetime: string;
}

/** チャンネル単位の集計データ */
export interface ChannelStats {
  channel_id: string;
  channel_name: string;
  messages_sent: number;
  mentions_received: number;
  reactions_given: number;
  reactions_received: number;
  thread_participations: number;
  files_shared: number;
  message_details: MessageDetail[];
}

/** 空の ChannelStats を生成するヘルパー */
export function emptyChannelStats(
  channelId: string,
  channelName: string,
): ChannelStats {
  return {
    channel_id: channelId,
    channel_name: channelName,
    messages_sent: 0,
    mentions_received: 0,
    reactions_given: 0,
    reactions_received: 0,
    thread_participations: 0,
    files_shared: 0,
    message_details: [],
  };
}
```

`ChannelStats` はチャンネル単位の集計データを表します。`conversations.history` はページネーションによって複数回に分けてメッセージを取得するため、1 回の API コールで完全な集計結果が得られるとは限りません。各ページの処理結果を `ChannelStats` に累積していき、全ページの取得が完了した時点で最終的な集計データが確定します。

`emptyChannelStats()` ヘルパー関数は、新しいチャンネルの処理を開始する際にゼロ初期化された `ChannelStats` を生成します。

`MessageDetail` は個々のメッセージの詳細情報を保持します。`text_preview` は先頭 100 文字のみを記録し、メッセージ全文は保存しません。これはデータ量の節約と、過度なプライバシー情報の保持を避けるための設計判断です。

### SlackMessage インターフェース

集計関数の入力となるメッセージの型を定義します。`conversations.history` のレスポンスに含まれるメッセージオブジェクトの主要フィールドを型付けしたものです。

```typescript
// utils/stats_aggregator.ts

export interface SlackMessage {
  user?: string;
  subtype?: string;
  ts: string;
  text?: string;
  thread_ts?: string;
  reply_users?: string[];
  files?: unknown[];
  reactions?: { users?: string[]; count?: number }[];
}
```

`any[]` ではなく専用のインターフェースを使うことで、存在しないプロパティへのアクセスをコンパイル時に検出でき、コードの安全性が向上します。

### 集計関数の実装

> 📁 完全なコードは `utils/stats_aggregator.ts` を参照してください。

```typescript
// utils/stats_aggregator.ts — extractStatsFromMessages の要点
export function extractStatsFromMessages(
  messages: SlackMessage[],
  userId: string,
  stats: ChannelStats,  // ミュータブルに累積更新
): void {
  for (const msg of messages) {
    // 1. 自分の送信メッセージ（subtype === undefined で通常メッセージのみ）
    // 2. メンション検出（text に <@userId> を含むか）
    // 3. リアクション集計（given / received）
    // 4. スレッド参加検出（reply_users に含まれるか）
    // 5. ファイル共有（自分のメッセージの files.length）
  }
}
```

この関数は `conversations.history` のレスポンスに含まれるメッセージ配列を 1 件ずつ走査し、各メッセージから該当する活動データを抽出します。引数の `stats` オブジェクトを直接更新（ミュータブル）する設計で、ページネーションをまたいだ呼び出しでも同じ `ChannelStats` に累積していきます。

### 統計カウントロジックの一覧

各統計項目がどの条件でカウントされるかをまとめます。

| 項目 | 条件 |
|---|---|
| メッセージ送信 | `user === userId` かつ `subtype === undefined` |
| メンション受信 | `text` に `<@userId>` が含まれる |
| リアクション付与 | `reaction.users` に `userId` が含まれる |
| リアクション受信 | 自分のメッセージへの全リアクション数 |
| スレッド参加 | `reply_users` に `userId` が含まれる |
| ファイル共有 | 自分のメッセージの `files.length` |

以下、各抽出パターンについて詳しく解説します。

### パターン 1: 自分の送信メッセージ

```typescript
if (msg.user === userId && msg.subtype === undefined) {
```

`msg.user === userId` で投稿者が自分であることを確認し、さらに `msg.subtype === undefined` で通常のメッセージであることを確認しています。

なぜ `subtype` のチェックが必要なのでしょうか。Slack のメッセージには、ユーザーが直接入力した通常のメッセージの他に、システムが自動生成するメッセージが存在します。例えば、チャンネルのトピックを変更すると `subtype: "channel_topic"` のメッセージが生成され、ファイルをアップロードすると `subtype: "file_share"` のメッセージが生成されます。これらはユーザーの意図的な「発言」ではないため、活動統計から除外します。

`subtype` が `undefined`（プロパティが存在しない）であることが、ユーザーが自分でテキストを入力して送信した通常のメッセージである条件です。`msg.subtype === undefined` という厳密な比較を使用するのはこのためです。

### パターン 2: メンション検出

```typescript
if (msg.text?.includes(`<@${userId}>`)) {
```

Slack のメッセージ本文では、メンションは `<@U01ABCDEF>` という内部形式で表現されます。画面上は `@名前` と表示されますが、API で取得するテキストにはこの内部形式がそのまま含まれています。したがって、`<@${userId}>` という文字列パターンを検索するだけで、自分宛てのメンションを検出できます。

この方法で検出するメンションは、明示的に `@名前` と入力されたもののみです。`@channel` や `@here` によるメンションは別の形式（`<!channel>` や `<!here>`）で表現されるため、このパターンには該当しません。MyStats では個人宛ての明示的なメンションのみを集計対象としています。

### パターン 3: リアクション集計

```typescript
if (msg.reactions) {
  for (const reaction of msg.reactions) {
    if (reaction.users?.includes(userId)) {
      stats.reactions_given++;
    }
    if (msg.user === userId) {
      stats.reactions_received += reaction.count;
    }
  }
}
```

リアクションの集計は 2 つの側面から行います。

**自分が付けたリアクション（`reactions_given`）**: 各リアクションオブジェクトの `users` 配列に自分のユーザー ID が含まれていれば、そのリアクションを自分が付けたことを意味します。リアクションの種類（`:thumbsup:` や `:heart:` など）に関わらず、1 リアクション = 1 カウントとして集計します。

**自分がもらったリアクション（`reactions_received`）**: メッセージの投稿者が自分（`msg.user === userId`）である場合、そのメッセージに付けられたすべてのリアクションの `count` を合計します。ここで `reaction.count` を使用するのは、同じ種類のリアクションが複数のユーザーから付けられている場合にその総数を取得するためです。個別のユーザーを追跡する必要はなく、「自分の発言にどれだけリアクションがもらえたか」という総量が重要な指標となります。

なお、`conversations.history` のレスポンスに `reactions` フィールドが含まれるのは、そのメッセージにリアクションが付いている場合のみです。リアクションがないメッセージには `reactions` プロパティ自体が存在しないため、最初に `if (msg.reactions)` で存在チェックを行っています。

### パターン 4: スレッド参加検出

```typescript
if (msg.thread_ts && msg.reply_users?.includes(userId)) {
  stats.thread_participations++;
}
```

スレッド参加の検出には `reply_users` プロパティを利用しています。`reply_users` はスレッドの親メッセージに付与されるプロパティで、そのスレッドに返信したユーザーの ID 一覧が格納されています。

ここで重要な設計判断があります。スレッドの返信を個別に取得するには `conversations.replies` API を別途呼び出す必要がありますが、これは追加の API コールを消費します。MyStats では「スレッドに参加したかどうか」という情報で十分であり、個々の返信内容を取得する必要はありません。そのため、親メッセージの `reply_users` を参照するだけで、追加の API コールなしにスレッド参加を検出しています。

`msg.thread_ts` が存在するメッセージはスレッドに関連するメッセージです。親メッセージの場合は `msg.thread_ts === msg.ts`（自身のタイムスタンプがスレッドのルートタイムスタンプと一致する）、返信の場合は `msg.thread_ts !== msg.ts` となります。`reply_users` は親メッセージにのみ含まれるため、この条件分岐と合わせて使用します。

### パターン 5: スレッド返信の判定

メッセージが通常の投稿なのかスレッド返信なのかは、以下のロジックで判定します。

```typescript
is_thread_reply: !!msg.thread_ts && msg.thread_ts !== msg.ts,
```

Slack のメッセージにおいて、`thread_ts` と `ts` の関係は以下のように整理できます。

| `thread_ts` | `ts` との関係 | メッセージの種類 |
|---|---|---|
| `undefined` | ― | 通常のメッセージ（スレッドなし） |
| 値あり | `thread_ts === ts` | スレッドの親メッセージ |
| 値あり | `thread_ts !== ts` | スレッドへの返信メッセージ |

`thread_ts !== ts` が成立するメッセージは、他のメッセージのスレッドに対する返信です。`thread_ts` にはスレッドの親メッセージの `ts` が格納されており、自身の `ts` とは異なる値になります。この判定は `MessageDetail` の `is_thread_reply` プロパティに記録し、エクスポートデータでの分析に活用します。

### パターン 6: ファイル共有

```typescript
if (msg.user === userId && msg.files?.length) {
  stats.files_shared += msg.files.length;
}
```

ファイル共有の検出は比較的シンプルです。自分が投稿したメッセージに `files` 配列が含まれていれば、その件数を加算します。1 つのメッセージに複数のファイルを添付できるため、`msg.files.length` を使ってファイル数をカウントしています。

---

## 期間解決ユーティリティ

ユーザーが選択した「今日」「今週」「カスタム期間」といった抽象的な期間指定を、API に渡す具体的な Unix タイムスタンプに変換するユーティリティを実装します。

### 設計方針

期間の解決は、ユーザーインターフェース層（フォームの選択肢）とデータ取得層（API のパラメータ）を橋渡しする重要な変換処理です。この処理を独立したユーティリティ関数として切り出すことで、テスタビリティと再利用性を確保します。

### 実装

> 📁 完全なコードは `utils/period_resolver.ts` を参照してください。

```typescript
// utils/period_resolver.ts — 要点

export interface Period {
  from: string; // "YYYY-MM-DD"
  to: string;   // "YYYY-MM-DD"
}

// 期間種別 → ISO 日付文字列に変換
export function resolvePeriod(
  type: "today" | "this_week" | "custom",
  customFrom?: string, customTo?: string,
  now?: Date,  // テスト用の注入ポイント
): Period { /* ... */ }

// Period → conversations.history 用 Unix タイムスタンプに変換
export function periodToTimestamps(period: Period): { oldest: string; latest: string } {
  // from は T00:00:00Z、to は T23:59:59Z として変換
  // ...
}
```

この実装では、期間の解決とタイムスタンプへの変換を 2 つの関数に分離しています。

### Period インターフェース

```typescript
export interface Period {
  from: string; // ISO 8601 date string (YYYY-MM-DD)
  to: string;   // ISO 8601 date string (YYYY-MM-DD)
}
```

`Period` は `from` と `to` の 2 つの ISO 日付文字列（`YYYY-MM-DD` 形式）を持つシンプルなインターフェースです。タイムスタンプではなく日付文字列を使うことで、表示用途（進捗メッセージ、ジョブレコード）にそのまま利用でき、タイムゾーンの曖昧さも回避できます。

### resolvePeriod 関数

`resolvePeriod` は `type` パラメータにユニオン型 `"today" | "this_week" | "custom"` を使用し、コンパイル時に不正な期間種別を検出できるようにしています。第 4 引数の `now` はテスト用の注入ポイントで、テスト時に任意の日時を指定することで決定的なテストが書けます。

**today**: `formatDate(today)` で現在日付を `YYYY-MM-DD` 形式に変換し、`from` と `to` に同じ値を設定します。

**this_week**: 月曜日起点で、月曜日から日曜日までの 7 日間（フルウィーク）を返します。`day === 0`（日曜日）の場合は 6 日前が月曜日、それ以外は `1 - day` で月曜日までのオフセットを計算します。`to` は現在時刻ではなく日曜日の日付を返すため、週の途中でも完全な週範囲が得られます。

**custom**: `customFrom` と `customTo` をそのまま返します。未指定の場合はエラーをスローします。

### periodToTimestamps 関数

```typescript
export function periodToTimestamps(
  period: Period,
): { oldest: string; latest: string }
```

`Period` オブジェクトを `conversations.history` API に渡す Unix タイムスタンプに変換する関数です。`from` は `T00:00:00Z`（日の開始）、`to` は `T23:59:59Z`（日の終了）として変換します。戻り値は `oldest` と `latest` の文字列で、API パラメータにそのまま渡せます。

この 2 段階の設計により、日付の解決（`resolvePeriod`）とタイムスタンプ変換（`periodToTimestamps`）を独立してテストでき、ジョブレコードには人間が読める日付文字列を保存しつつ、API 呼び出し時にのみタイムスタンプに変換するという柔軟な運用が可能です。

---

## start_collection_functionの実装

収集ジョブの初期化を担う `start_collection_function` を実装します。この Function は、ユーザーが収集を開始した際に最初に呼び出され、以下の処理を行います。

1. ウォッチチャンネルの取得
2. 期間の解決
3. ジョブ ID の生成
4. 進捗メッセージの投稿
5. ジョブレコードの作成

実際のメッセージ取得処理はこの Function では行いません。ジョブレコードを Datastore に保存し、後続の非同期処理（第 10 章）に委ねます。

### Function 定義

```typescript
// functions/start_collection.ts
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";
import WatchedChannelsDatastore from "../datastores/watched_channels.ts";
import CollectionJobsDatastore from "../datastores/collection_jobs.ts";
import { resolvePeriod } from "../utils/period_resolver.ts";
import { JobStatus } from "../types/index.ts";

export const StartCollectionFunction = DefineFunction({
  callback_id: "start_collection_function",
  title: "収集ジョブ初期化",
  source_file: "functions/start_collection.ts",
  input_parameters: {
    properties: {
      user_id: { type: Schema.slack.types.user_id },
      period: { type: Schema.types.string },
      date_from: { type: Schema.types.string },
      date_to: { type: Schema.types.string },
    },
    required: ["user_id", "period"],
  },
  output_parameters: {
    properties: {
      success: { type: Schema.types.boolean },
      message: { type: Schema.types.string },
    },
    required: ["success"],
  },
});
```

`input_parameters` には `user_id`（収集対象のユーザー）、`period`（期間種別）、`date_from` / `date_to`（カスタム期間の場合の日付）を定義しています。`date_from` と `date_to` は `required` に含めていません。これらはカスタム期間の場合のみ必要なオプションパラメータです。

`output_parameters` は `success`（成功・失敗）と `message`（結果メッセージ）を返します。Workflow の後続ステップでこの結果を参照し、ユーザーに通知できます。

### Function 本体の実装

> 📁 完全なコードは `functions/start_collection.ts` を参照してください。

```typescript
// functions/start_collection.ts — ハンドラの要点
export default SlackFunction(StartCollectionFunction,
  async ({ inputs, client }) => {
    // 1. watched_channels から対象ユーザーのチャンネル一覧を query
    // 2. resolvePeriod() で期間を解決
    // 3. crypto.randomUUID() でジョブ ID 生成
    // 4. client.chat.postMessage で進捗メッセージを DM に投稿
    // 5. collection_jobs Datastore にジョブレコードを put（status: "pending"）
    return { outputs: { success: true, message: "..." } };
  },
);
```

### 各ステップの詳細解説

**ステップ 1: ウォッチチャンネル取得** — 第 7 章で実装した `watched_channels` Datastore から、対象ユーザーが登録したウォッチチャンネルの一覧を取得します。1 件も登録されていない場合は `success: false` を返して処理を終了します。

**ステップ 2: 期間解決** — `resolvePeriod` 関数を呼び出し、ユーザーが選択した期間を `Period` オブジェクトに変換します。

**ステップ 3: ジョブ ID 生成** — `crypto.randomUUID()` は Deno のランタイムが提供する UUID v4 生成関数です。衝突の確率は実質的にゼロです。

**ステップ 4: 進捗メッセージ投稿** — `client.chat.postMessage` で進捗メッセージをユーザーの DM に投稿します。`channel` パラメータにユーザー ID を指定すると、そのユーザーへの DM として投稿されます。各チャンネルの処理状況を「待機中」として列挙し、第 10 章で実装するジョブプロセッサが `chat.update` API でこのメッセージをリアルタイムに更新します。投稿したメッセージの `ts` をジョブレコードに保存します。

**ステップ 5: ジョブレコード作成** — ジョブの全情報を `collection_jobs` Datastore に保存します。各フィールドの役割を以下の表にまとめます。

| フィールド | 初期値 | 役割 |
|---|---|---|
| `job_id` | UUID v4 | ジョブの一意識別子 |
| `user_id` | 入力値 | 収集対象のユーザー ID |
| `status` | `JobStatus.PENDING` | ジョブの状態（`pending` → `collecting` → `completed` / `failed`） |
| `period_from` / `period_to` | 解決済み日付 | 収集対象期間 |
| `channel_ids` | JSON 文字列 | 対象チャンネル ID の配列（JSON シリアライズ） |
| `current_channel_index` | `0` | 現在処理中のチャンネルのインデックス |
| `current_cursor` | `""` | ページネーションカーソル（空文字 = 最初のページ） |
| `partial_stats` | JSON 文字列 | 現在のチャンネルの部分集計データ |
| `completed_stats` | `"[]"` | 処理完了したチャンネルの集計データの配列 |
| `progress_ts` | メッセージ `ts` | 進捗メッセージのタイムスタンプ（更新用） |
| `created_at` / `updated_at` | 現在時刻 | レコードの作成・更新日時 |
| `error_message` | `""` | エラーが発生した場合のメッセージ |

`channel_ids`、`partial_stats`、`completed_stats` が JSON 文字列として保存されている点に注目してください。Slack Platform の Datastore は配列型やオブジェクト型をネイティブにサポートしていないため、JSON シリアライズして文字列型のフィールドに格納しています。取り出す際は `JSON.parse()` でデシリアライズします。

`status` フィールドはジョブのライフサイクルを管理する重要なフラグです。`types/index.ts` で定義した `JobStatus` 定数を使い、マジック文字列を避けています。初期値は `JobStatus.PENDING`（`"pending"`）で、ジョブプロセッサが処理を開始すると `JobStatus.COLLECTING`（`"collecting"`）に更新されます。全チャンネルの処理が完了すると `JobStatus.COMPLETED`（`"completed"`）に、エラーが発生すると `JobStatus.FAILED`（`"failed"`）に遷移します。ジョブプロセッサは `status` が `"pending"` または `"collecting"` のジョブを検索して処理を続行する設計です。

---

## collect_workflowの実装

`start_collection_function` を Workflow に組み込み、ユーザーが収集期間を選択して収集を開始できるようにします。

> 📁 完全なコードは `workflows/collect_workflow.ts` を参照してください。

```typescript
// workflows/collect_workflow.ts — 3 ステップ構成の要点

// ステップ1: 収集設定フォーム（OpenForm）
//   - period: "today" | "this_week" | "custom"（enum + choices）
//   - date_from / date_to: Schema.slack.types.date（カスタム時のみ）
const formStep = CollectWorkflow.addStep(Schema.slack.functions.OpenForm, { /* ... */ });

// ステップ2: 収集ジョブ初期化
const resultStep = CollectWorkflow.addStep(StartCollectionFunction, {
  user_id: CollectWorkflow.inputs.user_id,
  period: formStep.outputs.fields.period,
  date_from: formStep.outputs.fields.date_from,
  date_to: formStep.outputs.fields.date_to,
});

// ステップ3: 結果メッセージの DM 送信
CollectWorkflow.addStep(Schema.slack.functions.SendDm, {
  user_id: CollectWorkflow.inputs.user_id,
  message: resultStep.outputs.message,
});
```

この Workflow は 3 つのステップで構成されます。

### ステップ 1: フォーム表示

ビルトインの `OpenForm` Function を使用して、収集設定フォームをユーザーに表示します。フォームには以下の 3 つのフィールドがあります。

**収集期間（`period`）**: ドロップダウンリストから「今日」「今週」「カスタム期間」を選択します。`enum` と `choices` を使って選択肢を定義しています。`enum` は API レベルで受け付ける値の制約、`choices` は UI に表示されるラベルのマッピングです。

**開始日・終了日（`date_from` / `date_to`）**: カスタム期間を選択した場合に入力するフィールドです。`required` に含まれていないため、「今日」や「今週」を選んだ場合は空欄のまま送信できます。型に `Schema.slack.types.date` を使用しており、Slack の日付ピッカー UI が表示されます。

### ステップ 2: 収集ジョブ初期化

フォームの出力値を `StartCollectionFunction` に渡します。`formStep.outputs.fields.period` のように、フォームの各フィールドの値は `outputs.fields.<フィールド名>` で参照できます。

### ステップ 3: 結果メッセージの送信

ビルトインの `SendDm` Function でジョブ初期化の結果をユーザー DM に送信します。`user_id` を指定することで、そのユーザーへの DM として送信されます。

Workflow の `input_parameters` には `interactivity` と `user_id` を定義しています。`interactivity` はフォーム表示に必須であり、`user_id` は収集対象のユーザーを特定するために使用します。これらの値は Link Trigger の `TriggerContextData` から供給されます。

### Workflow の起動方法

この Workflow は、メインメニュー Workflow から呼び出す想定です。メインメニューで「データ収集」を選択すると、この `collect_workflow` が起動し、収集設定フォームが表示されます。Link Trigger から直接起動することも可能ですが、MyStats ではメインメニューを経由する統一的な UX を採用しています。

---

## レートリミットの壁

ここまで収集ロジックと初期化処理を実装しましたが、実際にメッセージを取得する前に、Slack Platform の最大の制約について理解しておく必要があります。それがレートリミットです。

### 制約の具体値

非 Marketplace アプリ（MyStats を含むカスタムアプリ）には、以下の制約が課されています。

| 制約 | 値 | 影響 |
|---|---|---|
| `conversations.history` の `limit` 上限 | 15 件 / リクエスト | 1 回で取得できるメッセージ数が極めて少ない |
| API レートリミット | 約 1 リクエスト / 分 | 連続した API コールが不可能 |
| Function タイムアウト | 60 秒（デプロイ後） | 同期的な全件取得が時間的に不可能 |

`limit` の上限が 15 件というのは、Marketplace に公開されたアプリの 1000 件と比較して極めて少ない値です。これは非 Marketplace アプリが Slack のインフラに過度な負荷をかけることを防ぐための制限です。

### 所要時間の見積もり

レートリミットを考慮すると、メッセージ取得には以下の時間がかかります。

| チャンネルタイプ | 週間メッセージ数 | 必要な API コール数 | 所要時間 |
|---|---|---|---|
| 静かなチャンネル | 5〜30 | 1〜2 | 1〜2 分 |
| 普通のチャンネル | 30〜100 | 2〜7 | 2〜7 分 |
| 活発なチャンネル | 100〜300 | 7〜20 | 7〜20 分 |
| 非常に活発なチャンネル | 300〜500 | 20〜34 | 20〜34 分 |

例えば、週間 100 件のメッセージがあるチャンネルでは、`100 / 15 = 7`（切り上げ）回の API コールが必要です。1 分に 1 回しかコールできないため、最低 7 分かかります。

### 複数チャンネルの場合

MyStats では複数のウォッチチャンネルを登録できます。3 チャンネル構成の場合、全体の所要時間は以下のようになります。

| 構成例 | チャンネルごとの見積もり | 合計所要時間 |
|---|---|---|
| 静か × 3 | 1〜2 分 × 3 | 3〜6 分 |
| 普通 × 3 | 2〜7 分 × 3 | 6〜21 分 |
| 混在（静か + 普通 + 活発） | 1 + 5 + 15 分 | 約 21 分 |

3 チャンネルの一般的な構成では **6〜21 分が目安** です。活発なチャンネルが含まれると、30 分を超えることもあります。

### 同期的な収集が不可能な理由

ここで重要なのは、Slack Platform の Function には **60 秒のタイムアウト制限** があることです（デプロイ後の本番環境の場合）。つまり、1 つの Function の実行は 60 秒以内に完了しなければなりません。

上記の見積もりから明らかなように、数分〜数十分かかるメッセージ収集を 60 秒以内に完了させることは物理的に不可能です。仮にレートリミットがなかったとしても、大量のメッセージを逐次処理するには時間がかかります。

以下の図は、同期処理がタイムアウトに達する流れを示しています。

```
User clicks "Start Collection"
    |
Function execution starts
    |
Channel 1: API call (15 msgs)      <-- Wait 1 min
Channel 1: API call (next 15 msgs) <-- Wait 1 min
Channel 1: API call (next 15 msgs) <-- Wait 1 min
    |
......
    |
X Function timeout (over 60 seconds)
```

つまり、収集開始から完了までを 1 つの Function で同期的に処理する設計は成り立ちません。

### 解決策: 非同期ジョブキューパターン

この問題の解決策として、MyStats は **非同期ジョブキューパターン** を採用しています。本章で実装した `start_collection_function` がジョブレコードを Datastore に作成し、Scheduled Trigger で平日朝に起動するジョブプロセッサが全チャンネルを一括処理します。

ユーザーの操作（収集開始）とデータ収集処理を分離し、以下のように動作します。

```
User clicks "Start Collection"
    |
start_collection_function:
  Create job record in Datastore
  Post progress message to DM
  -> Completes immediately (few seconds)
    |
Job processor (Chapter 10, weekday morning):
  Channel 1: Fetch all pages (15 msgs each) -> Channel 1 done
  Channel 2: Fetch all pages (15 msgs each) -> Channel 2 done
  ...
  All channels done -> Export -> DM notification
```

ジョブプロセッサは 1 回の実行で全チャンネルの全ページを処理します。API コール間に 1 秒の待機を入れてレートリミットに対応し、レートリミットエラー時は指数バックオフでリトライします。処理の中間状態は `current_channel_index`、`completed_stats` としてジョブレコードに保存されるため、万が一の障害時にも再実行で続きから処理を再開できます。

この非同期ジョブキューパターンの詳細な実装は第 10 章で行います。本章では「なぜ同期的な処理ができないのか」「どのような解決策を取るのか」の概要を理解しておいてください。

---

## collection_jobsテーブル（プレビュー）

`start_collection_function` でジョブレコードを保存する `collection_jobs` Datastore の定義をプレビューします。完全な実装と詳細な解説は第 10 章で行いますが、本章のコードが参照するため、テーブル定義をここで確認しておきます。

```typescript
// datastores/collection_jobs.ts
import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

const CollectionJobsDatastore = DefineDatastore({
  name: "collection_jobs",
  primary_key: "job_id",
  attributes: {
    job_id: { type: Schema.types.string },
    user_id: { type: Schema.types.string },
    status: { type: Schema.types.string },
    period_from: { type: Schema.types.string },
    period_to: { type: Schema.types.string },
    channel_ids: { type: Schema.types.string },
    current_channel_index: { type: Schema.types.number },
    current_cursor: { type: Schema.types.string },
    partial_stats: { type: Schema.types.string },
    completed_stats: { type: Schema.types.string },
    progress_ts: { type: Schema.types.string },
    created_at: { type: Schema.types.string },
    updated_at: { type: Schema.types.string },
    error_message: { type: Schema.types.string },
  },
});

export default CollectionJobsDatastore;
```

### フィールドの設計思想

このテーブルは単なるジョブの記録ではなく、**処理の中断と再開を可能にする状態マシン** として設計されています。

**状態管理フィールド**: `status`、`current_channel_index`、`current_cursor` の 3 つで、ジョブプロセッサがどこまで処理を進めたかを正確に追跡します。`status` はジョブ全体のライフサイクル、`current_channel_index` は何番目のチャンネルを処理中か、`current_cursor` はそのチャンネル内のページネーション位置を表します。

**データ蓄積フィールド**: `partial_stats` は処理中のチャンネルの途中経過、`completed_stats` は処理完了したチャンネルの集計結果を保持します。ページネーションのたびに `partial_stats` が更新され、チャンネルの処理が完了すると `completed_stats` に移動します。

**UX 関連フィールド**: `progress_ts` は進捗メッセージの更新に使用するタイムスタンプです。`error_message` はエラー発生時のデバッグ情報を保持します。

### なぜ JSON 文字列で保存するのか

`channel_ids`、`partial_stats`、`completed_stats` は配列やオブジェクトのデータですが、すべて `Schema.types.string` として定義し、JSON 文字列で保存しています。

Slack Platform の Datastore は DynamoDB をベースとしており、各フィールドは `string`、`number`、`boolean` といったスカラー型のみをサポートしています。配列型（`Schema.types.array`）も利用可能ですが、ネストされたオブジェクトの配列は制約が多く、柔軟なスキーマ変更が困難です。

JSON 文字列として保存することで、以下のメリットが得られます。

- データ構造を自由に変更できる（スキーマ変更が不要）
- TypeScript の型システムでデシリアライズ後のデータを型安全に扱える
- ネストされた複雑な構造も問題なく保存できる

デメリットとしては、Datastore のクエリで JSON 内部のフィールドを直接検索できないことが挙げられます。しかし、ジョブの検索は `status` や `user_id` で行うため、実用上の問題はありません。

---

## まとめ

本章では、MyStats のメッセージ収集機能を構成する以下の要素を実装しました。

**活動データ抽出ロジック（`stats_aggregator.ts`）**: `conversations.history` のレスポンスから、自分の発言・メンション・リアクション・スレッド参加・ファイル共有の 6 種類のデータを抽出する関数を実装しました。`msg.subtype === undefined` によるシステムメッセージの除外、`<@USER_ID>` パターンによるメンション検出、`reply_users` を活用した API コール節約など、各抽出パターンの設計意図を詳しく解説しました。

**期間解決ユーティリティ（`period_resolver.ts`）**: 「今日」「今週」「カスタム期間」を ISO 日付文字列（`Period` インターフェース）に変換する `resolvePeriod` 関数と、`Period` を Unix タイムスタンプに変換する `periodToTimestamps` 関数を実装しました。月曜起点の週計算（月曜〜日曜のフルウィーク）や、テスト用の `now` 引数注入にも対応しています。

**収集ジョブ初期化（`start_collection.ts`）**: ウォッチチャンネルの取得、期間の解決、ジョブ ID の生成、進捗メッセージの投稿、ジョブレコードの作成を行う Function を実装しました。この Function は収集の「開始」を担い、実際のメッセージ取得は行いません。

**データ収集ワークフロー（`collect_workflow.ts`）**: フォーム表示と収集ジョブ初期化を 2 ステップで実行する Workflow を実装しました。

**レートリミットの理解**: 非 Marketplace アプリの `limit` 上限 15 件と API レートリミットの影響で、同期的な収集が不可能であることを確認しました。3 チャンネル構成では 6〜21 分の所要時間が見込まれ、60 秒のタイムアウト制限をはるかに超えます。

本章の実装では、収集リクエストを受け付けてジョブレコードを作成するところまでが完了しました。ジョブレコードは Datastore に `"pending"` 状態で保存され、進捗メッセージがユーザーの DM に投稿されます。しかし、この時点ではまだ実際のメッセージ取得は行われていません。

次章（第 9 章）では、収集結果の JSON エクスポートとファイルアップロードの実装を行います。`files.getUploadURLExternal` → ファイルアップロード → `files.completeUploadExternal` という 3 ステップのアップロードフローを学びます。

そして第 10 章で、本章で導入した非同期ジョブキューパターンの完全な実装に取り組みます。Scheduled Trigger で平日朝に起動するジョブプロセッサが、ジョブレコードの `status`・`current_channel_index`・`current_cursor` を参照しながら少しずつメッセージを取得し、`stats_aggregator.ts` で集計し、全チャンネルの処理完了後にエクスポート処理を実行する――という一連のフローを実装します。テスト時には手動トリガーで即時実行することも可能です。
