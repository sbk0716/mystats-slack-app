# Slack Platformとは何か

**目的**: Slack Platform の全体像を把握し、従来の Bot 開発との違い・4 つのコア概念・本書で作るアプリ「MyStats」の構成を理解する

> 本書で使用する専門用語は「Appendix: リファレンス」にまとめています。初めての概念が出てきた際にご参照ください。

---

## Slack Platform の全体像

Slack Platform は、Slack が 2022 年後半から提供を開始した **次世代のアプリケーション開発基盤** です。従来の Slack Bot 開発では、開発者が自前のサーバーを用意し、Bolt SDK（Node.js / Python）でアプリケーションを構築・運用する必要がありました。Slack Platform はこのモデルを根本から刷新し、**Slack 自身がアプリケーションのホスティングとインフラ管理を担う** サーバーレス基盤を提供します。

### 3 つの特徴

| 特徴 | 説明 |
| --- | --- |
| **Deno Runtime** | アプリケーションは Deno Runtime 上で動作する。Node.js ではなく Deno を採用することで、TypeScript のネイティブサポート・セキュリティサンドボックス・Web 標準 API への準拠が得られる |
| **ホスティング型** | Slack がインフラを管理するサーバーレス基盤。開発者はサーバーのプロビジョニング・スケーリング・パッチ適用を一切意識しない |
| **CLI 中心の開発体験** | `slack create` でプロジェクト生成、`slack run` でローカル開発、`slack deploy` で本番デプロイ。Slack CLI がビルド・デプロイ・権限管理を一手に担う |

開発者の視点で見ると、Slack Platform での開発フローは以下のようになります。

開発は以下の 5 ステップで進みます。

1. `slack create` でプロジェクトの雛形を生成する
2. TypeScript で Function / Workflow を実装する
3. `slack run` でローカル開発サーバーを起動する（ホットリロード対応）
4. Slack 上で Trigger を実行して動作確認する
5. `slack deploy` で本番デプロイする

```
Development Flow:

  (1) slack create        Generate project scaffold
           |
  (2) Write code          Implement Function / Workflow in TypeScript
           |
  (3) slack run           Start local dev server (hot reload)
           |
  (4) Test on Slack       Execute Trigger to test workflow
           |
  (5) slack deploy        Deploy to Slack infrastructure
```

このフローの中で、開発者がインフラの設定やサーバーの構築を行う場面は一切ありません。AWS・GCP・Azure のアカウントも不要です。Slack のワークスペースさえあれば、すぐに開発を始められます。

### Slack Platform のアーキテクチャ

Slack Platform のアプリケーションは、Slack のクラウドインフラ上で実行されます。内部的には、各 Function の呼び出しが独立した Deno プロセスとして起動され、処理完了後に破棄されるステートレスな実行モデルです。

以下の図は、Slack Cloud 上でアプリケーションが実行される際の構成要素の関係を示しています。Trigger がワークフローを起動し、Workflow が Function を順に実行し、Function は必要に応じて Datastore（DynamoDB ベース）にデータを読み書きします。開発者の責務はコードを書いて `slack deploy` するだけで、実行環境・スケーリング・可用性は Slack が管理します。

```mermaid
flowchart TD
    subgraph Slack Cloud
        T[Trigger] -->|Invoke| W[Workflow]
        W -->|Execute| F[Function]
        F -->|Read/Write| D[Datastore - DynamoDB]
    end
```

この構成により、開発者は **ビジネスロジックの実装に集中** できます。インフラの監視・スケーリング・セキュリティパッチの適用は Slack 側の責務です。

---

## 従来の Slack Bot 開発との違い

Slack Platform の位置づけを正確に理解するために、従来の Bolt SDK を使った開発と比較します。

### 開発モデルの比較

| 項目 | Bolt SDK（従来） | Slack Platform（次世代） |
| --- | --- | --- |
| **ランタイム** | Node.js / Python / Java | Deno（TypeScript ネイティブ） |
| **ホスティング** | 自前サーバー（AWS, Heroku 等） | Slack がホスティング |
| **デプロイ** | 各クラウドの手順に従う | `slack deploy` の一発 |
| **インフラ管理** | 開発者の責務 | Slack の責務 |
| **データ永続化** | 外部 DB を自前で用意 | 組み込み Datastore（DynamoDB ベース） |
| **認証モデル** | Bot Token / User Token を手動管理 | マニフェストベースの自動管理 |
| **Workflow Builder** | 連携不可（別途 Webhook で接続） | ネイティブ統合 |
| **ローカル開発** | `ngrok` 等でトンネリング | `slack run` でソケットモード自動接続 |
| **課金** | クラウドインフラの料金 | Slack プランに含まれる |

### 認証モデルの変化

従来の Slack Bot 開発では、Bot Token（`xoxb-`）や User Token（`xoxp-`）を開発者が手動で取得・管理する必要がありました。トークンの漏洩防止・ローテーション・スコープ管理は開発者の責務であり、運用上の大きな負担でした。

Slack Platform では、**マニフェストファイル**（`manifest.ts`）に必要な権限（スコープ）を宣言的に記述します。Slack CLI がデプロイ時にマニフェストを読み取り、適切なトークンを自動発行・管理します。開発者がトークン文字列を直接扱う場面はありません。

```typescript
// manifest.ts での権限宣言（イメージ）
export default Manifest({
  name: "MyStats",
  botScopes: [
    "channels:history",      // チャンネルのメッセージ履歴を読み取る
    "channels:read",         // チャンネル情報を取得する
    "chat:write",            // メッセージを送信する
    "files:write",           // ファイルをアップロードする
    "reactions:read",        // リアクション情報を取得する
  ],
});
```

この宣言的なアプローチにより、「このアプリがどの権限を持っているか」がコードを見るだけで明確になります。

### Bolt SDK との使い分け

Slack Platform は万能ではありません。以下のような場合は、引き続き Bolt SDK が適しています。

| ケース | 推奨 |
| --- | --- |
| Slack 内で完結する処理 | **Slack Platform** |
| 外部 API への大量リクエスト | Bolt SDK（実行時間制限なし） |
| 既存の Node.js / Python 資産の活用 | Bolt SDK |
| 複雑なデータベース操作 | Bolt SDK（RDB 等を自由に選択可能） |
| Workflow Builder との統合 | **Slack Platform** |
| サーバー管理をしたくない | **Slack Platform** |
| Function の実行時間が 15 秒以内 | **Slack Platform** |
| 長時間バッチ処理 | Bolt SDK |

本書で作る MyStats は「Slack 内のデータを収集して JSON 出力する」アプリであり、Slack Platform の得意領域に合致します。ただし、Slack API のレートリミットへの対処として非同期ジョブキューパターンを採用する点が、本書の技術的なハイライトの一つです（第 10 章で詳しく解説します）。

---

## 4 つのコア概念

Slack Platform のアプリケーションは、**Function**・**Workflow**・**Trigger**・**Datastore** の 4 つの概念で構成されます。これらの関係を理解することが、Slack Platform 開発の第一歩です。

### 概念の一覧

| 概念 | 役割 | 配置フォルダ | 対応する章 |
| --- | --- | --- | --- |
| **Function** | 処理の最小単位。`DefineFunction` で型付きのインターフェースを定義し、`SlackFunction` で実装する | `functions/` | 第 4 章 |
| **Workflow** | Function を順序立てて実行するパイプライン。`DefineWorkflow` で定義し、`addStep` で Function を組み合わせる | `workflows/` | 第 5 章 |
| **Trigger** | Workflow を起動するきっかけ。Link / Scheduled / Event / Webhook の 4 種類がある | `triggers/` | 第 6 章 |
| **Datastore** | DynamoDB ベースの組み込み NoSQL データベース。設定データの永続化に使用する | `datastores/` | 第 7 章 |

> **Note**: 「配置フォルダ」列に示した `functions/`・`workflows/`・`triggers/`・`datastores/` は、第 3 章で実行する `slack create` コマンドがプロジェクトの雛形として自動生成するディレクトリです。開発者が手動で作成する必要はありません。各フォルダに対応する概念の `.ts` ファイルを配置していく形で開発を進めます。

### 概念の関係図

以下の図は、4 つのコア概念がどのように関係するかを示しています。Trigger（Link / Scheduled / Event / Webhook の 4 種類）が Workflow を起動し、Workflow 内で Function A → Function B と順に実行され、Function は Datastore にデータを読み書きします。各 Function の出力は次の Function の入力として渡されます。

```mermaid
flowchart LR
    T[Trigger] -->|Invoke| W[Workflow]
    W -->|Execute| FA[Function A]
    FA -->|Output| FB[Function B]
    FB -->|Read/Write| D[Datastore]
```

### Function（関数）

Function は Slack Platform における **処理の最小単位** です。一つの Function は一つの明確な責務を持ち、型付きの入力を受け取り、型付きの出力を返します。

Function の定義は 2 段階で行います。

**① DefineFunction でインターフェースを定義**

以下は `functions/collect_messages.ts` に記述するコードのイメージです。`DefineFunction` で Function の名前・入出力の型を宣言します。

```typescript
// DefineFunction: 関数のスキーマ（入出力の型）を宣言する
// Schema: 型定義に使うオブジェクト（Schema.types = 基本型, Schema.slack.types = Slack 固有型）
import { DefineFunction, Schema } from "deno-slack-sdk/mod.ts";

export const CollectMessagesFunction = DefineFunction({
  callback_id: "collect_messages",                  // アプリ内で一意の識別子
  title: "Collect Messages",                        // Workflow Builder の UI に表示される名前
  description: "指定チャンネルのメッセージを収集する",
  source_file: "functions/collect_messages.ts",      // プロジェクトルートからの相対パス
  input_parameters: {
    properties: {
      channel_id: { type: Schema.slack.types.channel_id }, // Slack 固有型: チャンネル選択 UI が出る
      start_date: { type: Schema.types.string },           // 基本型: 汎用的な文字列
    },
    required: ["channel_id", "start_date"],  // 必須パラメータの列挙
  },
  output_parameters: {
    properties: {
      message_count: { type: Schema.types.integer }, // 次のステップに渡す出力を定義
    },
    required: ["message_count"],
  },
});
```

**② SlackFunction で処理を実装**

同じファイル（`functions/collect_messages.ts`）に、`SlackFunction` で実際の処理ロジックを記述します。①で定義したスキーマと紐づけることで、入出力の型が自動的に推論されます。

```typescript
// SlackFunction: DefineFunction で宣言したスキーマに実装（ハンドラ）を紐づける関数
import { SlackFunction } from "deno-slack-sdk/mod.ts";
import { CollectMessagesFunction } from "./definition.ts";

export default SlackFunction(
  CollectMessagesFunction,                    // DefineFunction で定義したスキーマと紐づける
  async ({ inputs, client }) => {             // inputs は型推論され、client は Slack API クライアント
    const result = await client.conversations.history({
      channel: inputs.channel_id,             // inputs.channel_id は string 型として推論される
    });
    return { outputs: { message_count: result.messages.length } }; // output_parameters に合わせて返す
  },
);
```

入力・出力が型で保護されているため、Workflow で Function を接続する際にコンパイル時点で型不一致を検出できます。

### Workflow（ワークフロー）

Workflow は **Function を順序立てて実行するパイプライン** です。`addStep` メソッドで Function を追加し、前の Function の出力を次の Function の入力に渡すことでデータフローを構築します。

以下は `workflows/stats_workflow.ts` に記述するコードのイメージです。`DefineWorkflow` で Workflow を定義し、`addStep` で Function を順番に追加していきます。

```typescript
// DefineWorkflow: Function を順序立てて実行するパイプラインを定義する
import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { CollectMessagesFunction } from "../functions/definition.ts";
import { ExportJsonFunction } from "../functions/definition.ts";

export const StatsWorkflow = DefineWorkflow({
  callback_id: "stats_workflow",
  title: "Stats Workflow",
  input_parameters: {
    properties: {
      user_id: { type: Schema.slack.types.user_id }, // Trigger から渡されるユーザー ID
    },
    required: ["user_id"],
  },
});

// Step 1: メッセージを収集 — addStep の戻り値で出力を受け取る
const collectStep = StatsWorkflow.addStep(CollectMessagesFunction, {
  channel_id: "C01234567",     // Function の input_parameters に対応
  start_date: "2026-03-01",
});

// Step 2: JSON にエクスポート — Step 1 の出力を Step 2 の入力に渡す
StatsWorkflow.addStep(ExportJsonFunction, {
  message_count: collectStep.outputs.message_count, // ステップ間のデータフロー
});
```

Workflow 自体はロジックを持ちません。Function の **組み合わせと実行順序** を定義することが Workflow の役割です。

### Trigger（トリガー）

Trigger は **Workflow を起動するきっかけ** を定義します。4 種類の Trigger が用意されており、ユースケースに応じて使い分けます。

| 種類 | 起動方法 | 主なユースケース |
| --- | --- | --- |
| **Link Trigger** | Slack 上のリンクをクリック | 手動実行（オンデマンドでデータ収集） |
| **Scheduled Trigger** | cron 形式のスケジュール | 定期実行（毎日・毎週のデータ収集） |
| **Event Trigger** | Slack イベントの発生 | リアルタイム反応（メッセージ投稿時に自動収集） |
| **Webhook Trigger** | 外部からの HTTP リクエスト | 外部システム連携（CI/CD パイプラインからの起動） |

本書の MyStats では、**Link Trigger**（ユーザーが手動でデータ収集を開始）と **Scheduled Trigger**（非同期ジョブキューの実行エンジン）を中心に使用します。

### Datastore（データストア）

Datastore は Slack Platform に **組み込まれた NoSQL データベース** です。内部的には Amazon DynamoDB をベースとしており、キーバリュー型のデータアクセスパターンに最適化されています。

以下は `datastores/channel_settings.ts` に記述するコードのイメージです。`DefineDatastore` でテーブル名・主キー・属性を宣言します。

```typescript
// DefineDatastore: DynamoDB ベースの組み込みデータベースのスキーマを定義する
import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

export const ChannelSettingsDatastore = DefineDatastore({
  name: "channel_settings",       // Datastore 名（API 呼び出し時に使用）
  primary_key: "id",              // DynamoDB のパーティションキーに相当
  attributes: {
    id: { type: Schema.types.string },                     // 主キー
    channel_id: { type: Schema.slack.types.channel_id },   // Slack 固有型も使える
    is_active: { type: Schema.types.boolean },             // 基本型: 真偽値
    created_at: { type: Schema.types.string },             // タイムスタンプを文字列で保存
  },
});
```

外部データベースの構築・接続設定は不要です。`manifest.ts` に Datastore の定義を含めるだけで、デプロイ時に Slack が自動でテーブルを作成します。

Datastore は設定データや軽量なメタデータの永続化に適しています。ただし、大量データの格納やリレーショナルなクエリには向いていません。本書では、監視対象チャンネルの設定やジョブキューの管理に Datastore を使用します。

ここまでで Slack Platform の 4 つのコア概念を学びました。次に、これらの概念を組み合わせて本書で構築するアプリの全体像を見ていきます。

---

## 本書で作るアプリ「MyStats」

### MyStats の概要

MyStats は、**Slack 上の自分の活動データを収集し、JSON ファイルとしてエクスポートする Bot** です。収集した JSON を LLM（大規模言語モデル）に渡すことで、日報・週報の自動生成に活用できます。

MyStats が提供する機能は大きく 2 つに分かれます。

| 機能 | 説明 |
| --- | --- |
| **データ収集・エクスポート** | 指定期間の活動データを Slack API から収集し、構造化された JSON ファイルとして DM に送信する |
| **チャンネル管理** | データ収集の対象チャンネルを Datastore で管理する。チャンネルの追加・削除・一覧表示が可能 |

### 収集するデータ

MyStats は以下のデータを収集します。すべて **自分自身の活動に限定** されます。

| データ種別 | 説明 | 使用する Slack API |
| --- | --- | --- |
| **送信メッセージ** | 自分が投稿したメッセージの本文・タイムスタンプ・チャンネル | `conversations.history` |
| **メンション受信** | 自分宛のメンションを含むメッセージ | `conversations.history` + フィルタリング |
| **リアクション（もらった）** | 自分のメッセージに付けられたリアクション | `conversations.history` + `reactions` フィールド |
| **リアクション（あげた）** | 自分が他のメッセージに付けたリアクション | `reactions.list` |
| **スレッド参加** | 自分が返信したスレッドの情報 | `conversations.history` + `conversations.replies` |
| **ファイル共有** | 自分がアップロードしたファイルのメタデータ | `conversations.history` + `files` フィールド |
| **チャンネル別活動量** | チャンネルごとの活動件数の集計 | 上記データから集計 |

### 収集しないデータ

プライバシーとセキュリティの観点から、以下のデータは **意図的に収集対象外** としています。

- **DM（ダイレクトメッセージ）の内容** — プライバシーの保護
- **他人の活動データ** — 自分の活動のみに限定
- **ブックマーク** — Slack API でのアクセスが制限されている
- **メッセージの編集履歴** — 収集の複雑さに対して価値が低い

### 完了時の出力

データ収集が完了すると、Bot からユーザーの DM にサマリーメッセージと JSON レポートファイルが届きます。サマリーメッセージの構成は以下のとおりです。

```
  MyStats
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  データ収集が完了しました

  収集サマリー（2026-02-28 〜 2026-03-05）

    送信メッセージ数:     42件
    メンション受信数:      8件
    リアクション:         15件もらった / 28件あげた
    スレッド参加数:       12件
    ファイル共有数:        3件

    チャンネル別活動:
       #dev-team   ██████████  24件
       #general    ████████░░  18件
       #random     ███░░░░░░░   5件

  JSONファイルをこのDMに添付しました。
```

以下は、実際に本番デプロイした MyStats Bot からの完了通知のスクリーンショットです。

![完了時のメッセージイメージ](https://storage.googleapis.com/zenn-user-upload/d702985d4284-20260308.png)
*MyStats Bot からの完了通知。統計サマリーとチャンネル別活動の棒グラフが DM に表示され、JSON レポートファイルも添付される*

サマリーメッセージには活動の全体像が含まれていますが、詳細データはすべて添付の JSON ファイルに格納されます。JSON ファイルの構造は第 9 章で詳しく設計します。

### MyStats のアーキテクチャ概要

MyStats の内部構成を Slack Platform の 4 つのコア概念にマッピングすると、以下のようになります。

以下の図は、MyStats アプリの内部構成を Slack Platform の 4 つのコア概念にマッピングしたものです。ユーザー操作（Link Trigger）と定期実行（Scheduled Trigger）の 2 系統から Workflow が起動され、各 Function が Slack API を呼び出してデータ収集・エクスポートを実行します。データは watched_channels（チャンネル設定）と collection_jobs（ジョブキュー）の 2 つの Datastore で管理されます。

```mermaid
flowchart TD
    U[User] -->|Click link| T1[channel_manage_trigger]
    U -->|Click link| T2[collect_trigger]
    S[Slack Platform] -->|Scheduled| T3[job_processor_trigger]

    T1 -->|Invoke| W1[channel_manage_workflow]
    T2 -->|Invoke| W2[collect_workflow]
    T3 -->|Invoke| W3[job_processor_workflow]

    W1 -->|Step1: Form| OF1[OpenForm]
    W1 -->|Step2: Execute| F1[ManageChannelsFunction]
    W1 -->|Step3: Notify| DM1[SendDm]

    W2 -->|Step1: Form| OF2[OpenForm]
    W2 -->|Step2: Create job| F2[StartCollectionFunction]
    W2 -->|Step3: Notify| DM2[SendDm]

    W3 -->|Step1: Process| F3[ProcessJobStepFunction]

    F1 -->|Read/Write| DS1[watched_channels Datastore]
    F2 -->|Read| DS1
    F2 -->|Write| DS2[collection_jobs Datastore]
    F3 -->|Read/Write| DS2
    F3 -->|API call| API[Slack API]
    F3 -->|On complete| EX[JSON Report + Upload]
```

### レイヤー構成

| レイヤー | 役割 | 主なファイル |
|---|---|---|
| Trigger | ユーザー操作やスケジュールでワークフローを起動 | `triggers/*.ts` |
| Workflow | 処理ステップを定義・連結 | `workflows/*.ts` |
| Function | ビジネスロジックの実装 | `functions/*.ts` |
| Utility | 共通ロジック（集計・フォーマット・エクスポート） | `utils/*.ts` |
| Type | 型定義・定数 | `types/*.ts` |
| Datastore | データ永続化 | `datastores/*.ts` |

---

## 想定する運用フロー

### MyStats + LLM で日報・週報を自動生成

MyStats の出力する JSON ファイルは、LLM に渡すためのデータソースとして設計されています。以下のフローで日報・週報を自動生成できます。

MyStats が出力する JSON ファイルを、GitHub のコミット履歴やカレンダーの予定データと合わせて LLM（ChatGPT、Claude、Gemini など）に投入することで、コンテキストの豊富な日報・週報を自動生成できます。LLM への投入方法は Web UI へのペースト、API 経由、Claude Code 等の CLI ツール経由など、読者の環境に合わせて自由に選択できます。

```
  +-----------+
  |  MyStats  |---> JSON Output ---+
  +-----------+                    |
  +-----------+                    +---> LLM ---> Daily/Weekly Report
  |  GitHub   |---> Data       ----+
  +-----------+                    |
  +-----------+                    |
  | Calendar  |---> Schedule   ----+
  +-----------+
```

このフローでは、複数のデータソースを LLM に統合的に投入することで、コンテキストの豊富なレポートを自動生成できます。

- **MyStats（Slack）**: チーム内でのコミュニケーション活動・議論の要点
- **GitHub**: コードの変更量・レビュー活動・Issue / PR の進捗
- **カレンダー**: 会議の参加状況・時間の使い方

これら 3 つのデータソースを組み合わせることで、「今週何をしたか」を網羅的に把握できます。

### 運用例

実際の運用では、以下のようなフローを想定しています。

実際の運用では、毎週金曜の夕方に MyStats で週次データを JSON エクスポートし、GitHub のコミットデータやカレンダーの予定と合わせて LLM に投入します。LLM が週報ドラフトを生成し、本人が確認・微修正するだけで提出できます。手動で 30 分近くかかっていた週報作成が 5 分程度に短縮されます。

```
  Every Friday 17:00
      |
      v
  (1) Export weekly data as JSON via MyStats
      |
      v
  (2) Feed JSON + GitHub data + Calendar to LLM
      |
      v
  (3) LLM generates weekly report draft
      |
      v
  (4) Review, minor edits, and submit
```

### 本書のスコープ

**本書は MyStats アプリの実装（JSON 出力まで）をスコープとしています。** LLM との連携部分（データ投入・プロンプト設計・レポート生成）は本書のスコープ外です。

JSON ファイルの出力形式は、LLM が解釈しやすい構造化データとして設計しますが、具体的な LLM 連携の実装は読者のユースケースに応じて自由に構築してください。

---

## 前提条件

本書を進めるにあたり、以下の環境と知識が必要です。

### 環境要件

| 項目 | 要件 | 備考 |
| --- | --- | --- |
| **Slack ワークスペース** | 有料プラン（Pro / Business+ / Enterprise Grid）または Developer Program サンドボックス | 無料プランでは Slack Platform を利用できない |
| **Slack CLI** | 最新版 | 第 2 章でインストール手順を解説 |
| **Deno** | 2.x 以上（1.x でも動作可能） | Slack CLI が自動インストールする場合もある |
| **OS** | macOS / Linux / Windows（WSL 推奨） | Slack CLI が対応する OS |
| **テキストエディタ** | VS Code 推奨 | Deno 拡張機能で TypeScript の補完が有効になる |

### Slack の組織階層

Slack Platform の開発では、CLI の出力に「Team」「Workspace」などの用語や ID が頻繁に表示されます。混乱しやすいポイントなので、ここで階層構造を整理しておきます。

Slack の組織階層は 3 段構成です。Enterprise Grid 環境では Organization（組織）が最上位にあり、その下に Workspace（ワークスペース）、さらにその下に Channel（チャンネル）が存在します。CLI では「Team」と表示されるものが Organization に該当します。

```
Organization (E0...)       <-- Enterprise Grid top level
    +-- Workspace (T0...)
         +-- Channel (C...)
```

- **Organization（組織）**: Enterprise Grid 環境における管理単位。複数の Workspace を束ねる。CLI では「Choose a team」として表示され、ID は `E0...` で始まる
- **Workspace（ワークスペース）**: ユーザーやチャンネルが所属する基本単位。アプリはここにインストールされる。CLI では「Choose a workspace」として表示され、ID は `T0...` で始まる

> **Note**: CLI が「Team」と表示するものは、実際には Organization（組織）です。歴史的経緯で「Team」という用語が残っていますが、Enterprise Grid 環境では Organization ID（`E0...`）が割り当てられます。

開発中によく登場する ID のプレフィックスを以下にまとめます。

| プレフィックス | 種別 | 例 |
| --- | --- | --- |
| `E0...` | Organization（組織）ID | E0123456789 |
| `T0...` | Workspace（ワークスペース）ID | T0123456789 |
| `U0...` | ユーザー ID | U0123456789 |
| `C0...` | チャンネル ID | C0123456789 |
| `A0...` | アプリ ID | A0123456789 |
| `Ft0...` | トリガー ID | Ft0123456789 |

### Developer Program サンドボックスについて

Slack の有料プランを持っていない場合は、[Slack Developer Program](https://api.slack.com/developer-program) に登録することで、**無料のサンドボックスワークスペース** を取得できます。サンドボックスは Slack Platform の全機能が利用可能であり、本書の内容をすべて試すことができます。

サンドボックスワークスペースの主な制限:

- メンバー数の上限あり
- 一部のエンタープライズ機能は利用不可
- 本番運用には適さない（あくまで開発・テスト用）

### 知識要件

| 項目 | レベル | 具体的に求められる知識 |
| --- | --- | --- |
| **TypeScript** | 基礎 | 型アノテーション、インターフェース、`async/await`、モジュールの `import/export` |
| **ターミナル操作** | 基本 | ディレクトリ移動、コマンド実行、環境変数の設定 |
| **Git** | 基本 | `clone`、`commit`、`push` の操作 |
| **Slack** | 日常利用 | チャンネル、DM、スレッド、リアクションの基本概念 |

Deno の知識は不要です。Node.js との差異（`import` 文の URL 指定、`deno.json` による設定など）は、必要に応じて本文中で解説します。

---

## 本書の進め方

本書は 11 章 + Appendix で構成されています。前半で Slack Platform のコア概念を一つずつ学び、後半で MyStats アプリを段階的に実装します。

### Part 1: Slack Platform の基礎（第 1 〜 6 章）

Slack Platform の 4 つのコア概念を、章ごとに一つずつ学びます。各章で小さなサンプルアプリを動かしながら、概念を体感的に理解します。

| 章 | タイトル | 学ぶこと |
| --- | --- | --- |
| **第 1 章** | Slack Platform とは何か（本章） | 全体像・コア概念・MyStats の構成 |
| **第 2 章** | 環境構築 | Slack CLI のインストール・プロジェクト作成・初回デプロイ |
| **第 3 章** | Hello World | starter-template を動かして 3 層パターンを体験 |
| **第 4 章** | Custom Function | 自作 Function の作成・型システム・エラーハンドリング |
| **第 5 章** | Workflow Builder 連携 | Workflow Builder から Custom Function を呼び出す |
| **第 6 章** | Trigger の使い分け | Link / Scheduled / Event / Webhook の 4 種類を実装 |

Part 1 が終わると、Slack Platform の開発に必要な基礎知識がすべて身についている状態になります。

### Part 2: MyStats アプリの実装（第 7 〜 10 章）

Part 1 で学んだ知識を総合して、MyStats アプリを段階的に実装します。

| 章 | タイトル | 実装すること |
| --- | --- | --- |
| **第 7 章** | Datastore によるチャンネル管理 | 監視対象チャンネルの CRUD 操作 |
| **第 8 章** | メッセージ収集 | `conversations.history` API でメッセージを収集 |
| **第 9 章** | JSON エクスポート | 3 ステップのファイルアップロードで JSON を DM に送信 |
| **第 10 章** | 非同期ジョブキュー | Scheduled Trigger + Datastore でレートリミット対応 |

Part 2 が終わると、MyStats アプリがローカル開発環境で完全に動作する状態になります。

### Part 3: 本番デプロイ（第 11 章）

| 章 | タイトル | 内容 |
| --- | --- | --- |
| **第 11 章** | 本番デプロイと運用 | `slack deploy` による本番デプロイ・CI/CD・トラブルシューティング |

### 各章の進め方

本書は **「読んで終わり」ではなく「動かして理解する」** ことを重視しています。各章は以下のパターンで構成されています。

各章は「概念の解説 → コードの実装 → 動作確認 → まとめ」の 4 段階で構成されています。まず機能の必要性と動作原理を理解し、手順に従ってコードを書き、`slack run` で Slack 上に反映して確認し、最後に学んだことを整理して次章への接続を行います。

```
  +-------------------+
  | Concept           |  Why this feature is needed, how it works
  +--------+----------+
           |
  +--------v----------+
  | Implementation    |  Write code following step-by-step instructions
  +--------+----------+
           |
  +--------v----------+
  | Verification      |  Run with slack run, test on Slack
  +--------+----------+
           |
  +--------v----------+
  | Summary           |  Review learnings, connect to next chapter
  +-------------------+
```

各章末で **コードが動くことを確認してから次の章に進む** ことを強く推奨します。Slack Platform の開発では、コードの変更が即座に Slack 上で反映されるため、細かい単位での動作確認が最も効率的な学習方法です。

---

## サンプルコード

本書のサンプルコードは GitHub で公開しています。

https://github.com/sbk0716/mystats-slack-app

---

## 参考ドキュメント

- [Slack Platform 公式ガイド](https://api.slack.com/automation) — Slack Platform の公式ドキュメント。Function / Workflow / Trigger / Datastore の API リファレンス
- [Deno Slack SDK](https://github.com/slackapi/deno-slack-sdk) — Slack Platform 用の Deno SDK。型定義やユーティリティ関数を提供
- [Slack CLI ドキュメント](https://api.slack.com/automation/cli) — Slack CLI のインストール・コマンドリファレンス
- [Slack Developer Program](https://api.slack.com/developer-program) — 無料のサンドボックスワークスペースを取得できる開発者プログラム

---

## 次の章へ

次章では、Slack Platform の開発環境を構築します。Slack CLI のインストール・プロジェクトの作成・ワークスペースへの初回接続を行い、`slack run` でローカル開発サーバーが起動する状態を目指します。
