# 最初のアプリ（Hello World）

**目的**: starter-template をローカルで動かし、**Function → Workflow → Trigger** の 3 層パターンを体験する

前章で Slack CLI・Deno・ワークスペースの開発者モードといった開発環境が整いました。本章ではいよいよ Slack Platform アプリを動かします。テンプレートに含まれる Sample Workflow をそのまま実行し、**Function → Workflow → Trigger** というパイプラインの動作を確認するところまでを一気に進めます。コードを書くのは次章からですが、ここで体験する 3 層パターンは以降すべての章で共通する基盤です。

---

## プロジェクトの作成

Slack CLI には、プロジェクトの雛形を生成する `slack create` コマンドが用意されています。以下のコマンドを実行します。

```bash
slack create mystats-app
```

対話形式でアプリの種類と言語を選択します。本書では Deno SDK を使用するため、以下のように選択してください。

```
? Select an app: Starter app Getting started Slack app
? Select a language: Deno Slack SDK
```

> **Note**: `slack create` には Bolt for JavaScript（Node.js）など他の選択肢も表示されます。本書では **Deno Slack SDK** を選択してください。対話形式をスキップしたい場合は、`slack create mystats-app --template https://github.com/slack-samples/deno-starter-template` でテンプレートを直接指定することもできます。

選択後、テンプレートのクローンと依存パッケージのインストールが自動的に行われます。

```
📂 Created a new Slack project
   Cloning template slack-samples/deno-starter-template
   To path /path/to/mystats-app

📦 Installed project dependencies
   Found mystats-app/.slack
   Found mystats-app/.slack/.gitignore
   Added mystats-app/.slack/config.json
   Found mystats-app/.slack/hooks.json
   Updated config.json manifest source to "project" (local)
   Cached dependencies with deno cache import_map.json

🧭 Explore the documentation to learn more
   Read the README.md or peruse the docs over at https://docs.slack.dev/tools/deno-slack-sdk
   Find available commands and usage info with slack help

📋 Follow the steps below to begin development
   Change into your project directory with cd mystats-app/
   Develop locally and see changes in real-time with slack run
   When you're ready to deploy for production with slack deploy
```

starter-template には Custom Function・Workflow・Trigger・Datastore の実装サンプルが含まれており、動作する雛形として参考になります。

プロジェクトが生成されたら、ディレクトリに移動します。

```bash
cd mystats-app
```

`.gitignore` にはランタイムキャッシュ等の除外設定が含まれています。

---

## プロジェクト構造の解説

`slack create` は、Slack Platform アプリに必要なファイルとフォルダを一式生成します。大きく分けると以下の 3 種類に分類できます。

1. **アプリの設定ファイル** — `manifest.ts`（アプリ定義）、`deno.jsonc`（Deno 設定）
2. **開発コードを配置するフォルダ** — `functions/`、`workflows/`、`triggers/`、`datastores/`（第 1 章で紹介した 4 つのコア概念に対応）
3. **ツール設定フォルダ** — `.slack/`（CLI 設定）、`.vscode/`（エディタ設定）、`.devcontainer/`（Dev Containers 設定）など

生成されたプロジェクトのディレクトリ構成を確認しましょう。starter-template の初期状態は以下のようになっています。

```
mystats-app/
├── manifest.ts            # アプリ定義（名前・スコープ・ワークフロー登録）
├── deno.jsonc             # Deno 設定・import map・タスク定義
├── .slack/
│   ├── config.json        # プロジェクト設定（manifest ソース・プロジェクト ID）
│   ├── hooks.json         # CLI → SDK の連携定義（get-hooks）
│   └── .gitignore         # apps.dev.json・cache/ を除外
├── .devcontainer/         # Dev Containers 設定（任意）
├── .vscode/
│   └── settings.json      # Deno 拡張の設定
├── assets/
│   └── default_new_app_icon.png  # アプリアイコン
├── datastores/            # Datastore 定義を配置
├── functions/             # Custom Function を配置
├── workflows/             # Workflow 定義を配置
└── triggers/              # Trigger 定義を配置
```

> **Note**: starter-template には `datastores/sample_datastore.ts`、`functions/sample_function.ts`（テスト付き）、`workflows/sample_workflow.ts`、`triggers/sample_trigger.ts` のサンプルファイルが含まれています。依存パッケージのバージョン管理は `deno.jsonc` の `imports` フィールドに統合されています。
>
> `.devcontainer/` は [VS Code Dev Containers](https://code.visualstudio.com/docs/devcontainers/containers) や GitHub Codespaces 用の設定フォルダで、`slack create` が自動生成します。内部には Dockerfile と `devcontainer.json`（Deno 拡張の自動インストール設定など）が含まれています。ローカルに Deno と Slack CLI をインストール済みであれば使用する必要はなく、削除しても動作に影響しません。本書ではローカル開発を前提とするため、以降の解説では省略します。

それぞれの役割を把握しておきましょう。

### manifest.ts — アプリの身分証明書

`manifest.ts` はアプリ全体の定義ファイルです。Node.js プロジェクトにおける `package.json` に相当する存在で、以下の情報を一元管理します。

- アプリ名・説明・アイコン
- 使用する Workflow の一覧
- 使用する Datastore の一覧（第 7 章で追加）
- 必要な Bot スコープ（`chat:write`、`channels:history` など）
- 外部通信先ドメイン（`outgoingDomains`）

Slack Platform はこの `manifest.ts` をビルド時に解析し、アプリに必要な権限を自動的に算出します。Workflow や Datastore を新しく作ったら、必ずここに登録する必要があります。

### deno.jsonc — Deno の設定ファイル

Deno のランタイム設定と import map を管理します。Slack SDK のバージョンピンもここで行います。JSON with Comments（`.jsonc`）形式なのでコメントを記述できます。

### .slack/ — Slack CLI の設定フォルダ

Slack CLI がプロジェクトを認識・管理するための設定を格納します。以下の 3 ファイルは `slack create` で自動生成され、通常は手動で編集する必要はありません。

| ファイル        | 役割                                                                           |
| --------------- | ------------------------------------------------------------------------------ |
| `config.json`   | manifest ソース（`"local"`）やプロジェクト ID を保持する                       |
| `hooks.json`    | CLI が SDK と連携するためのエントリポイント（`get-hooks` スクリプト）を定義する |
| `.gitignore`    | `apps.dev.json` と `cache/` を Git 管理から除外する                            |

さらに、開発やデプロイを進めると以下のファイルが追加で自動生成されます。

| ファイル         | 生成タイミング        | Git 追跡 | 役割                                           |
| ---------------- | --------------------- | -------- | ---------------------------------------------- |
| `apps.dev.json`  | `slack run`（初回）   | No       | ローカル開発用アプリの app_id 等を保持する     |
| `apps.json`      | `slack deploy`（初回）| Yes      | 本番デプロイ用アプリの app_id 等を保持する     |

`apps.dev.json` は開発者ごとに異なる内容になるため `.gitignore` で除外されています。一方、`apps.json` はチームメンバーが同じ本番アプリに対してデプロイできるよう、Git の追跡対象になっています。

### 開発コードフォルダ（functions・workflows・triggers・datastores）

これらは規約ではなく慣例的なディレクトリです。Slack Platform はファイルパスの命名規則を強制しないため、自由にディレクトリを構成できます。しかし、`functions/`・`workflows/`・`triggers/`・`datastores/` の 4 層構造にしておくと、チームメンバーや将来の自分が迷わずにコードを見つけられるため、本書ではこの慣例に従います。

---

## starter-template のコードを読む

コードを書く前に、starter-template に含まれるサンプルコードを読んで **Function → Workflow → Trigger** の関係を理解しましょう。

### Sample Function（functions/sample_function.ts）

`functions/sample_function.ts` は Custom Function の実装例です。Custom Function は Slack Platform におけるロジックの最小単位で、入力パラメータを受け取り、処理を行い、出力パラメータを返します。

Sample Function は以下のことを行います。

1. フォームから受け取ったメッセージを加工する
2. Datastore にオブジェクトを保存する
3. 加工後のメッセージを出力する

ファイルの構造は **DefineFunction**（スキーマ定義）+ **SlackFunction**（実装本体）の 2 パートに分かれています。`DefineFunction` で入出力の型を宣言し、`SlackFunction` でハンドラを記述するのが Slack Platform の基本パターンです。

### Sample Workflow（workflows/sample_workflow.ts）

`workflows/sample_workflow.ts` は Workflow の実装例です。Workflow は複数のステップ（Function 呼び出し）を順番に実行するパイプラインで、Custom Function 単体では Slack 上から実行できませんが、Workflow に組み込むことで Trigger から起動可能になります。

Sample Workflow は 3 つのステップで構成されています。

1. **Step 1**: `OpenForm`（ビルトイン Function）— フォームを表示し、ユーザー入力を収集
2. **Step 2**: `Sample function`（Custom Function）— 入力メッセージを加工し、Datastore に保存
3. **Step 3**: `SendMessage`（ビルトイン Function）— 加工済みメッセージをチャンネルに投稿

ここで重要なのは **ステップの出力を次のステップの入力に渡す**というデータフローです。Step 1 のフォーム出力が Step 2 に渡り、Step 2 の処理結果が Step 3 のメッセージとして使われます。この宣言的なデータ受け渡しが、Workflow 設計の核心です。

`Schema.slack.functions.SendMessage` のようなビルトイン Function も用意されており、自分で実装しなくてもメッセージ送信・フォーム表示といった一般的な操作が使えます。

| ビルトイン Function | 機能                            |
| ------------------- | ------------------------------- |
| `SendMessage`       | チャンネルにメッセージを送信    |
| `SendDm`            | ダイレクトメッセージを送信      |
| `ReplyInThread`     | スレッドに返信                  |
| `AddReaction`       | リアクションを追加              |
| `OpenForm`          | フォームを表示（第 4 章で詳しく扱う） |

### Sample Trigger（triggers/sample_trigger.ts）

`triggers/sample_trigger.ts` は Trigger の実装例です。Trigger は Workflow を起動するきっかけを定義します。Slack Platform には 4 種類の Trigger があります。

| Trigger 種別          | 起動タイミング             | 主な用途                         |
| --------------------- | -------------------------- | -------------------------------- |
| **Link Trigger**      | ユーザーがリンクをクリック | 手動実行・テスト                 |
| **Scheduled Trigger** | cron 式で定期実行          | バッチ処理・定期集計             |
| **Event Trigger**     | Slack イベント発生時       | メッセージ投稿・リアクション追加 |
| **Webhook Trigger**   | 外部から HTTP リクエスト   | CI/CD 連携・外部サービス連携     |

Sample Trigger は最もシンプルな **Link Trigger**（`TriggerTypes.Shortcut`）です。Slack 上にクリック可能なリンクを生成し、ユーザーがそのリンクをクリックすると Workflow が起動します。

Trigger の `inputs` には `TriggerContextData.Shortcut` からランタイム値（`user_id`、`channel_id`、`interactivity`）が自動的に注入されます。これにより、「誰が」「どのチャンネルで」起動したのかをハードコードする必要がなく、同じリンクを異なるチャンネルに貼っても正しく動作します。

### manifest.ts — すべてを束ねる

starter-template の `manifest.ts` を見ると、Workflow の登録・Bot スコープ・Datastore の登録がまとめて宣言されています。

| プロパティ        | 説明                                                                         |
| ----------------- | ---------------------------------------------------------------------------- |
| `name`            | Slack 上に表示されるアプリ名                                                 |
| `description`     | アプリの説明文                                                               |
| `icon`            | アプリアイコンのパス（プロジェクトルートからの相対パス）                     |
| `workflows`       | アプリが使用する Workflow の配列。ここに登録しないと使えない                 |
| `outgoingDomains` | アプリが通信する外部ドメインのホワイトリスト。外部通信なしなら空配列         |
| `botScopes`       | アプリの Bot ユーザーに付与する OAuth スコープ                               |

`botScopes` に `chat:write` が指定されているのは、`SendMessage` ビルトイン Function がチャンネルにメッセージを投稿するために必要だからです。後の章で `conversations.history`（メッセージ取得）や `files:write`（ファイルアップロード）を使う際には、対応するスコープをここに追加していきます。

`outgoingDomains` は Slack Platform のセキュリティ機構のひとつで、`fetch()` 等で外部 API を呼び出す場合、そのドメインを明示的に登録する必要があります。登録されていないドメインへの通信はブロックされます。

---

## slack run でローカル実行

starter-template のコード構成を理解したら、実際に動かしてみましょう。プロジェクトルートで以下のコマンドを実行します。

```bash
slack run
```

> **Note**: 企業プロキシ環境（Netskope 等）を使用している場合は、`DENO_CERT` 環境変数を指定してください（第 2 章のトラブルシューティング参照）。
> ```bash
> DENO_CERT=/path/to/nscacert.pem slack run
> ```

初回実行時には、いくつかの対話的な選択を求められます。

```
? Select an app  Create a new app
? Choose a team  your-sandbox E0XXXXXXXX
```

1. **Select an app** — 初回は `Create a new app` を選択します。ワークスペースに開発用アプリが自動的にインストールされます。2回目以降は既存アプリを選択します
2. **Choose a team** — 開発に使用する組織を選択します。`E0...` で始まる Organization ID が表示されます（第 1 章の「Slack の組織階層」参照）

OrG プランの場合は、続けてワークスペースの選択が表示されます。

```
🔔 If you leave this team, you can no longer manage the installed apps
   Installed apps will belong to the team if you leave the workspace

💡 Your app will be installed to the "your-sandbox" organization
   If you'd like, you can restrict access to only users in a particular workspace

? Choose a workspace to grant access: your-sandbox T0XXXXXXXX
```

3. **Choose a workspace** — アプリへのアクセスを許可するワークスペースを選択します。`T0...` で始まる Workspace ID が表示されます

続けて、Trigger の作成を求められます。starter-template には `triggers/sample_trigger.ts` が含まれているので、それを選択します。

```
⚡ Listing triggers installed to the app...
   There are no triggers installed for the app

⚡ Create a trigger
   Searching for trigger definition files under 'triggers/*'...
   Found 1 trigger definition file

? Choose a trigger definition file: triggers/sample_trigger.ts

⚡ Trigger successfully created!

   Sample trigger (local) Ft0XXXXXXXXXX (shortcut)
   Created: 2026-03-08 01:28:32 +09:00 (0 seconds ago)
   Collaborators:
     your_user @ U0XXXXXXXX
   Can be found and used by:
     everyone in all workspaces in this org granted to this app
   https://slack.com/shortcuts/Ft0XXXXXXXXXX/xxxxxxxxxxxxxxxxxxxx

✨ your_user of your-sandbox
Connected, awaiting events
```

`slack run` を実行すると、以下のことが内部で行われます。

1. **manifest.ts の解析** — アプリ定義が読み取られ、必要なスコープや Workflow が検証される
2. **開発用アプリのインストール** — ワークスペースに開発用アプリがインストールされる（初回のみ）
3. **Trigger の作成** — 初回実行時、`triggers/` 配下の定義ファイルから Trigger を作成するか確認される
4. **WebSocket 接続** — ローカルマシンと Slack のサーバー間に WebSocket トンネルが確立される
5. **イベント待ち受け** — Trigger からの起動やイベントを待ち受ける状態になる

重要なポイントとして、**ローカル実行モードではアプリのコードはあなたのマシン上で実行されます**。Slack のサーバーは WebSocket 経由でイベントを転送するだけで、Function のロジックはローカルの Deno ランタイムで動作します。これにより、コード変更のたびにデプロイし直す必要がなく、高速な開発サイクルを実現できます。

`slack run` は Ctrl+C で停止できます。停止してもアプリのインストール状態は維持されるため、再度 `slack run` すればすぐに開発を再開できます。

> **Note**: 2 回目以降の `slack run` では、既にインストール済みのアプリが表示されるので、それを選択するだけで起動できます。Trigger も初回に作成済みなので再作成は不要です。毎回「Create a new app」を選ぶとアプリが増え続けてしまうため、必ず既存アプリを選択してください。不要なアプリが増えた場合は `slack app list` で一覧表示、`slack app delete` で削除できます。

---

## Link Trigger の動作確認

`slack run` 起動時に Trigger が作成されると、Link Trigger URL が表示されます。この URL を使って動作確認を行います。

```
https://slack.com/shortcuts/Ft0XXXXXXXXXX/xxxxxxxxxxxxxxxxxxxx
```

> **Tip**: `slack run` の初回起動時に Trigger を作成しなかった場合は、**別のターミナルウィンドウ**で以下のコマンドを実行して Trigger を作成できます。`--app local` を付けると対話選択をスキップできます。
> ```bash
> slack trigger create --trigger-def triggers/sample_trigger.ts --app local
> ```

### 動作確認手順

1. Slack クライアントを開く
2. 任意のチャンネル（例: `#general` や `#test-channel`）にアクセスする
3. メッセージ入力欄に Link Trigger URL を貼り付けて送信する
4. 送信されたリンクをクリックすると、「Start Workflow」ボタンが表示される

![Link Trigger の投稿と実行結果](https://storage.googleapis.com/zenn-user-upload/dc4b978a6319-20260308.png)
*Link Trigger URL を投稿すると「Start Workflow」ボタンが表示される。クリックすると Workflow が起動し、結果がチャンネルに投稿される*

5. フォームが表示されるので、送信先チャンネルとメッセージを入力して「Send message」をクリックする

![フォーム入力画面](https://storage.googleapis.com/zenn-user-upload/2fe118150472-20260308.png)
*Step 1 の OpenForm で表示されるフォーム。チャンネルとメッセージを入力して送信する*

6. チャンネルにメッセージが投稿される

Workflow Builder で確認すると、以下のように 3 ステップの構成が視覚的に表示されます。

![Workflow Builder でのステップ表示](https://storage.googleapis.com/zenn-user-upload/7a987ba15976-20260308.png)
*Sample workflow の 3 ステップ構成。フォーム表示 → Custom Function → メッセージ送信の流れが確認できる*

### ターミナルログの確認

`slack run` を実行しているターミナルには、以下のようなログがリアルタイムで表示されます。

```
2026-03-08 01:28:56 [info] [Wf0XXXXXXXXXX] Shortcut trigger successfully started execution
2026-03-08 01:28:56 [info] [Wf0XXXXXXXXXX] Workflow 'Sample workflow' started
2026-03-08 01:28:56 [info] [Wf0XXXXXXXXXX] Workflow step 1 of 3 started
2026-03-08 01:28:56 [info] [Fn010N] Function 'Collect info in a form' (Slack function) started
2026-03-08 01:29:05 [info] [Fn010N] Function 'Collect info in a form' (Slack function) completed
2026-03-08 01:29:06 [info] [Wf0XXXXXXXXXX] Workflow step 2 of 3 started
2026-03-08 01:29:07 [info] [Fn0XXXXXXXXXX] Function 'Sample function' (app function) started
2026-03-08 01:29:08 [info] [Datastore:SampleObjects] Datastore put succeeded
2026-03-08 01:29:09 [info] [Fn0XXXXXXXXXX] Function 'Sample function' (app function) completed
2026-03-08 01:29:10 [info] [Wf0XXXXXXXXXX] Workflow step 3 of 3 started
2026-03-08 01:29:11 [info] [Fn0102] Function 'Send a message to a channel' (Slack function) started
2026-03-08 01:29:11 [info] [Fn0102] Function 'Send a message to a channel' (Slack function) completed
2026-03-08 01:29:13 [info] [Wf0XXXXXXXXXX] Workflow 'Sample workflow' completed
```

このログから、Workflow の 3 つのステップが順番に実行されたことが確認できます。

1. **Step 1**: `OpenForm`（ビルトイン Function）— フォームを表示し、ユーザー入力を収集
2. **Step 2**: `Sample function`（Custom Function）— 入力メッセージを加工し、Datastore に保存
3. **Step 3**: `SendMessage`（ビルトイン Function）— 加工済みメッセージをチャンネルに投稿

このログは開発中のデバッグに非常に役立ちます。Function の開始・完了タイミングやエラーが発生した場合のスタックトレースがリアルタイムで確認できます。

メッセージが正しく表示されたら、最初の Slack Platform アプリの完成です。Function → Workflow → Trigger という 3 層のパイプラインが正しく動作していることが確認できました。

---

## 3 層アーキテクチャの振り返り

ここで、starter-template で体験した 3 つの構成要素の関係を整理しておきましょう。

以下の図は 3 層アーキテクチャの全体像です。ユーザーが Link Trigger をクリックすると、Slack が TriggerContextData（user_id, channel_id）を収集し、Workflow を起動します。Workflow は各ステップを順番に実行し、最終的に SendMessage でチャンネルに投稿します。manifest.ts がすべての Workflow・スコープ・ドメインを一元管理します。

```mermaid
flowchart TD
    T[Trigger - sample_trigger.ts] -->|Collect user_id, channel_id| W[Workflow - sample_workflow.ts]
    W -->|Step 1| F1[OpenForm - collect user input]
    F1 -->|Output: message, channel| F2[Step 2: Sample Function - process message]
    F2 -->|Output: formatted message| F3[Step 3: SendMessage - post to channel]
    W -.->|Registered in| M[manifest.ts - manages workflows, scopes, domains]
```

**データの流れ**を時系列で追うと、以下のようになります。

1. ユーザーが Link Trigger URL をクリックする
2. Slack が `TriggerContextData`（`user_id`、`channel_id`、`interactivity`）を収集する
3. Workflow が起動し、Step 1 の `OpenForm` がフォームを表示する
4. ユーザーがフォームに入力した内容が Step 2 の Custom Function に渡される
5. Custom Function が処理結果を出力し、Step 3 の `SendMessage` がチャンネルに投稿する

この **Trigger → Workflow → Function** のパターンは、Slack Platform アプリの基本構造です。今後どれだけ複雑なアプリを作る場合でも、この 3 層構造は変わりません。Workflow のステップ数が増え、Function のロジックが複雑になるだけです。

---

## トラブルシューティング

初回のセットアップで問題が発生することは珍しくありません。以下に代表的なエラーと対処法をまとめます。

| 症状                                      | 原因                                         | 対処法                                                                                    |
| ----------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `slack run` で manifest エラーが発生する  | import パスの誤り、または構文エラー          | `manifest.ts` の import パスを確認。`deno check manifest.ts` で型チェックを実行する       |
| Trigger 作成時に「workflow not found」    | Workflow が manifest に未登録                | `manifest.ts` の `workflows` 配列に Workflow が含まれているか確認する                     |
| メッセージが送信されない                  | `chat:write` スコープが不足                  | `manifest.ts` の `botScopes` に `"chat:write"` が含まれているか確認する                   |
| Function がタイムアウトする               | 処理時間の超過                               | ローカル実行は 15 秒、デプロイ後は 60 秒のタイムアウト。重い処理は分割する                |
| `slack run` で接続が確立しない            | ネットワークまたは認証の問題                 | `slack auth list` でログイン状態を確認。VPN 環境では WebSocket がブロックされる場合がある |
| `slack run` で `UnknownIssuer` SSL エラー | 企業プロキシ環境                             | `DENO_CERT=/path/to/ca.pem slack run` で CA 証明書を指定する（第 2 章参照）               |
| Trigger URL をクリックしても反応しない    | `slack run` が停止している                   | ローカル実行中は `slack run` プロセスが動作している必要がある。ターミナルを確認する       |

---

## まとめ

本章では、starter-template を使って Slack Platform アプリをローカル環境で動かし、3 層アーキテクチャを体験しました。

- **Function** がロジックの最小単位（`DefineFunction` + `SlackFunction`）
- **Workflow** が Function を組み合わせたパイプライン（`DefineWorkflow` + `addStep`）
- **Trigger** が Workflow を起動するきっかけ（Link / Scheduled / Event / Webhook）
- **manifest.ts** がすべてを束ねるアプリ定義

本章では starter-template のサンプルコードをそのまま動かしましたが、次章からはいよいよ自分でコードを書いていきます。まず Custom Function の作り方を学び、MyStats の本来の目的である振り返りのための機能を実装していきます。
