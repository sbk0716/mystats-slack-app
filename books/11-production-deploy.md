# 本番デプロイとCI/CD

**目的**: `slack deploy` コマンドによる本番環境へのデプロイ手順を理解し、本番用 Trigger の作成、GitHub Actions を使った CI/CD パイプラインの構築、サービストークンの管理、運用時のモニタリング手法までを習得する

---

ここまでの章で、MyStats アプリのすべての機能を実装してきました。チャンネル管理、メッセージ収集、ジョブキューによる非同期処理、そして JSON エクスポートまで、ローカル開発環境（`slack run`）で動作確認を重ねてきたはずです。しかし、ローカル環境で動くアプリはまだ「開発中のプロトタイプ」にすぎません。

本章では、MyStats を **本番環境にデプロイ** し、チームメンバーが日常的に使えるアプリケーションに仕上げます。Slack Platform のデプロイは驚くほどシンプルです。`slack deploy` コマンドひとつでコードがパッケージングされ、Slack のホスティング基盤にアップロードされます。しかし、シンプルであるがゆえに見落としやすいポイントもあります。本番用 Trigger の作成、CI/CD パイプラインの構築、サービストークンの安全な管理、そして運用時のモニタリング。これらを体系的に押さえることで、MyStats を安心して運用できる状態にしましょう。

---

## slack deploy による本番デプロイ

### デプロイ時に起こること

`slack deploy` コマンドを実行すると、以下の一連の処理が自動的に行われます。

1. **マニフェスト検証**: `manifest.ts` を解析し、定義されたワークフロー、ファンクション、データストア、スコープの整合性を検証する
2. **コードのパッケージング**: プロジェクト内の TypeScript ファイルと依存関係をバンドルする
3. **Slack ホスティングへのアップロード**: パッケージングされたコードを Slack の Deno ホスティング基盤にアップロードする
4. **アプリ設定の反映**: マニフェストに記述された Bot スコープ、データストア定義、ワークフロー構成などが本番環境に反映される

このプロセスにおいて、開発者がサーバーを用意したり、Docker イメージをビルドしたり、インフラ設定を行ったりする必要は一切ありません。Slack Platform は「コードを渡せばあとは任せてくれる」完全なマネージドホスティングを提供しています。

### slack run との違い

本番デプロイを正しく理解するために、`slack run`（ローカル開発モード）との違いを明確にしておきましょう。

| 項目 | slack run | slack deploy |
|---|---|---|
| 実行環境 | ローカルマシン | Slack のホスティング基盤 |
| タイムアウト | 15 分 | 60 秒 |
| Datastore | dev 環境（開発用データ） | prod 環境（本番データ） |
| Trigger | dev 用（自動作成） | prod 用（別途作成が必要） |
| ログ確認 | ターミナルに直接出力 | `slack activity` コマンド |
| ネットワーク | ローカルから Slack API に接続 | Slack 内部ネットワーク |
| 用途 | 開発・デバッグ | 実運用 |

特に注意すべき違いが 2 つあります。

**タイムアウトの違い**: `slack run` では Function のタイムアウトが 15 分ですが、`slack deploy` 後の本番環境では **60 秒** に短縮されます。MyStats ではジョブキューパターンを採用してこの制約に対応していますが、もし単一の Function で長時間処理を行うコードがあれば、本番デプロイ前に必ずリファクタリングが必要です。前章までで実装した `JobProcessorWorkflow` が 60 秒以内に各チャンネルの処理を完了するよう設計した理由は、まさにこの制約にあります。

**Datastore の分離**: `slack run` と `slack deploy` では、同じ Datastore 定義であっても物理的に別のデータ領域が使用されます。つまり、ローカル開発中に登録したウォッチチャンネルや収集ジョブのデータは、本番環境には存在しません。本番デプロイ後、ユーザーはゼロからチャンネル登録を行うことになります。この分離は、開発データが本番に混入することを防ぐ安全設計です。

### デプロイの実行

それでは、実際にデプロイを実行しましょう。プロジェクトのルートディレクトリで以下のコマンドを実行します。

```bash
slack deploy
```

コマンドを実行すると、対話的にワークスペースの選択を求められます。

```
? Choose a deployed environment Install to a new team
   myworkspace T012AB3CDEF

   Install to a new team
```

デプロイ先のワークスペースを選択すると、パッケージングとアップロードが開始されます。

```
📦 Packaging MyStats for deployment...
🚀 Deploying to myworkspace...

✅ MyStats deployed successfully!

   Dashboard:  https://api.slack.com/apps/A012BC3DEFG
   App ID:     A012BC3DEFG

⚠️  Triggers need to be created for deployed apps. Run:
   slack trigger create --trigger-def <trigger_definition_file>
```

出力の末尾に表示される警告が重要です。`slack deploy` はコードをデプロイしますが、**Trigger は自動的には作成されません**。次のセクションで本番用 Trigger を作成します。

---

## 本番用 Trigger の作成

### なぜ Trigger を再作成する必要があるのか

`slack run` でローカル開発を行っていた際に作成した Trigger は、すべて **dev 用（開発環境用）** です。これらの Trigger はローカルで動作しているアプリインスタンスに紐づいており、`slack deploy` で作成された本番アプリインスタンスとは別のエンティティです。

以下の図は、`slack run`（ローカル開発）と `slack deploy`（本番デプロイ）で作成される 2 つの独立したアプリインスタンスを示しています。Trigger・Datastore・ログはそれぞれ完全に分離されており、一方の環境のデータがもう一方に引き継がれることはありません。

```
Created by "slack run"       Created by "slack deploy"
┌──────────────────┐        ┌────────────────────┐
│  MyStats(local)  │        │ MyStats(deployed)  │
│  A0XXXXXXXXXX    │        │ A0YYYYYYYYYY       │
├──────────────────┤        ├────────────────────┤
│  Triggers        │        │ Triggers           │
│  Datastore       │        │ Datastore          │
│  Logs            │        │ Logs               │
└──────────────────┘        └────────────────────┘
 Runs on local PC            Runs on Slack server
```

Trigger、Datastore、ログは **完全に分離** されています。`(local)` で登録したウォッチチャンネルや収集ジョブは `(deployed)` には引き継がれません。`slack app list` で両方のインスタンスを確認できます。

したがって、本番環境でアプリを動かすためには、本番用の Trigger を改めて作成する必要があります。MyStats では以下の 3 つの Trigger を作成します。

### Link Trigger の作成

MyStats では、チャンネル管理用とデータ収集用の 2 つの Link Trigger を作成します。

```bash
slack trigger create --trigger-def triggers/channel_manage_trigger.ts --app deployed
slack trigger create --trigger-def triggers/collect_trigger.ts --app deployed
```

`--app deployed` を付けることで、対話選択をスキップして本番アプリに直接 Trigger を作成できます。このフラグを省略した場合は、対話的にアプリを選択する画面が表示されるので、deployed のアプリを選んでください。

作成が成功すると、Trigger URL が表示されます。

```
⚡ Trigger successfully created!

   チャンネル管理 Ft012AB3CDEF (shortcut)
   Created: 2026-03-07 10:48:21 +09:00 (0 seconds ago)
   https://slack.com/shortcuts/Ft012AB3CDEF/abc123...
```

これらの URL が、本番環境で MyStats を操作するためのエントリポイントです。URL をチャンネルのブックマークに追加したり、カンバスに貼り付けたりして、チームメンバーに共有しましょう。

### Scheduled Trigger の作成

次に、ジョブプロセッサーを定期実行するための Scheduled Trigger を作成します。

```bash
slack trigger create --trigger-def triggers/job_processor_trigger.ts --app deployed
```

作成が成功すると、以下のように表示されます。

```
⚡ Trigger successfully created!

   MyStats ジョブ処理 Ft034CD5EFGH (scheduled)
   Created: 2026-03-07 10:49:17 +09:00 (0 seconds ago)
```

> **Note**: Scheduled Trigger の出力にはスケジュール詳細（実行間隔など）は表示されません。スケジュール設定はトリガー定義ファイル（`triggers/job_processor_trigger.ts`）の `frequency: { type: "weekly", on_days: [...] }` で確認できます。

この Scheduled Trigger が平日朝 8:00（JST）に起動することで、ユーザーが投入した収集ジョブがバックグラウンドで処理されます。本番環境のジョブプロセッサーが正常に動作しているかどうかは、後述する `slack activity` コマンドで確認できます。

### Trigger 作成時のチェックリスト

本番用 Trigger の作成で見落としがちなポイントをまとめます。

- `--app deployed` を指定しているか（local ではないか）
- Link Trigger の URL をチームに共有したか
- Scheduled Trigger のスケジュール間隔が正しいか（平日朝）
- `slack trigger list --app deployed` で作成した Trigger が一覧に表示されるか

```bash
# 本番 Trigger の一覧を確認
slack trigger list --app deployed
```

---

## manifest.ts の最終形

ここで、MyStats の `manifest.ts` の最終形を確認しておきましょう。すべてのワークフロー、データストア、Bot スコープが正しく登録されている必要があります。

```typescript
import { Manifest } from "deno-slack-sdk/mod.ts";
import WatchedChannelsDatastore from "./datastores/watched_channels.ts";
import CollectionJobsDatastore from "./datastores/collection_jobs.ts";
import ChannelManageWorkflow from "./workflows/channel_manage_workflow.ts";
import CollectWorkflow from "./workflows/collect_workflow.ts";
import JobProcessorWorkflow from "./workflows/job_processor_workflow.ts";

export default Manifest({
  name: "MyStats",
  description: "Slack 振り返り Bot",
  icon: "assets/default_new_app_icon.png",
  workflows: [ChannelManageWorkflow, CollectWorkflow, JobProcessorWorkflow],
  outgoingDomains: [],
  datastores: [
    WatchedChannelsDatastore,
    CollectionJobsDatastore,
  ],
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
});
```

各要素の役割を改めて整理します。

| 要素 | 内容 | 用途 |
|---|---|---|
| `workflows` | 3 つのワークフロー | チャンネル管理、収集開始、ジョブ処理 |
| `datastores` | 2 つのデータストア | ウォッチチャンネル、収集ジョブ |
| `outgoingDomains` | 空配列 | 外部ドメインへのアクセスなし（Slack API のみ） |
| `botScopes` | 11 のスコープ | コマンド、チャンネル履歴読み取り、メッセージ送信、データストア操作、ファイル書き込み、ユーザー情報取得 |

`outgoingDomains` が空配列であることは、セキュリティの観点から重要です。MyStats は Slack API 以外の外部サービスとは一切通信しません。これにより、データが意図しない外部サービスに送信されるリスクを構造的に排除しています。

`botScopes` に列挙した 11 のスコープは、MyStats の各機能が必要とする **最小限の権限** です。例えば `channels:history` はパブリックチャンネルのメッセージ履歴を取得するために必要であり、`groups:history` はプライベートチャンネルに対応するために追加しています。`chat:write` はサマリーメッセージの送信に、`files:write` は JSON レポートのアップロードに、`users:read` はユーザー名の解決にそれぞれ使用します。不要なスコープを含めないことで、アプリのインストール時にユーザーが安心して承認できるようになります。

---

## GitHub Actions CI/CD

手動で `slack deploy` を実行するだけでもデプロイは可能ですが、チーム開発では **CI/CD パイプライン** を導入することが不可欠です。コードの品質チェックとデプロイを自動化することで、以下のメリットが得られます。

- フォーマットやリントの不統一を防止できる
- 型エラーのあるコードがデプロイされることを防止できる
- テストの通らないコードがデプロイされることを防止できる
- `main` ブランチへのマージをトリガーに自動デプロイが行われる
- デプロイ作業の属人化を排除できる

### ワークフローファイルの作成

プロジェクトのルートに `.github/workflows/deploy.yml` を作成します。

```yaml
# .github/workflows/deploy.yml
name: Deploy MyStats
on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Setup Deno
        uses: denoland/setup-deno@v2
        with:
          deno-version: v2.x

      - name: Format check
        run: deno fmt --check

      - name: Lint
        run: deno lint

      - name: Type check
        run: deno check manifest.ts

      - name: Test
        run: deno test --allow-read --allow-net

      - name: Install Slack CLI
        run: curl -fsSL https://downloads.slack-edge.com/slack-cli/install.sh | bash

      - name: Deploy
        env:
          SLACK_SERVICE_TOKEN: ${{ secrets.SLACK_SERVICE_TOKEN }}
        run: slack deploy --token $SLACK_SERVICE_TOKEN
```

### 各ステップの解説

この CI/CD パイプラインは、品質チェックとデプロイの 2 フェーズで構成されています。各ステップの役割を詳しく見ていきましょう。

**トリガー条件**: `on.push.branches: [main]` により、`main` ブランチに push（またはマージ）されたときにのみパイプラインが実行されます。feature ブランチへの push では実行されないため、開発中の不完全なコードがデプロイされることはありません。

**actions/checkout@v4**: リポジトリのソースコードをランナー上にチェックアウトします。GitHub Actions のすべてのワークフローで最初に実行する定番のステップです。

**denoland/setup-deno@v2**: Deno ランタイムをランナーにインストールします。`deno-version: v2.x` を指定することで、v2 系の最新安定版が使用されます。Slack Platform の Deno SDK は Deno 2.x / 1.x の両方で動作しますが、最新の v2 系を推奨します。

**deno fmt --check**: Deno の組み込みフォーマッターを使って、コードのフォーマットが統一されているかを検証します。`--check` フラグを付けることで、フォーマットの修正は行わず、不統一がある場合にエラー終了します。ローカルで `deno fmt` を実行してからコミットする習慣があればここで引っかかることはありませんが、万が一のセーフティネットとして機能します。

**deno lint**: Deno の組み込みリンターを実行します。未使用の変数、暗黙の `any` 型、その他のコード品質の問題を検出します。

**deno check manifest.ts**: TypeScript の型チェックを行います。`manifest.ts` を起点にすると、そこから import されているすべてのモジュール（ワークフロー、ファンクション、データストア）が型チェックの対象になります。型の不整合を事前に検出することで、実行時エラーのリスクを大幅に低減できます。

**deno test --allow-read --allow-net**: プロジェクト内のテストを実行します。`--allow-read` はテストデータの読み込みに、`--allow-net` は Slack API のモックやスタブのセットアップに必要です。テストが 1 件でも失敗すればパイプラインは停止し、デプロイは行われません。

**Install Slack CLI**: 公式のインストールスクリプトを使って、GitHub Actions のランナーに Slack CLI をインストールします。このステップは品質チェックがすべてパスした後に実行されるため、問題のあるコードに対してCLI のインストール時間が無駄にかかることはありません。

**Deploy**: 最後のステップで `slack deploy` を実行します。`--token` フラグにサービストークンを渡すことで、対話的な認証をスキップして自動デプロイが行われます。トークンは GitHub Secrets から環境変数として注入されるため、コード上にハードコードされることはありません。

### パイプラインの実行フロー

パイプライン全体の流れを整理すると、以下のようになります。`main` ブランチへの push をトリガーに、品質チェック（フォーマット・リント・型検査・テスト）を直列に実行し、すべてパスした場合のみ本番デプロイに進みます。いずれかのステップが失敗した時点でパイプラインは停止し、デプロイは行われません。

```
Push to main branch
    |
    v
Checkout source code
    |
    v
Setup Deno
    |
    v
Quality checks (fmt -> lint -> check -> test)
    |  * Stops here if any check fails
    v
Install Slack CLI
    |
    v
Production deploy (slack deploy)
```

品質チェックのステップが直列に実行される点に注目してください。`deno fmt --check` → `deno lint` → `deno check` → `deno test` の順に実行され、どれか 1 つでも失敗した時点でパイプラインは停止します。軽量なチェック（フォーマット、リント）を先に配置し、時間のかかるチェック（型検査、テスト）を後に配置することで、フィードバックループを短縮しています。

このパイプラインが Slack API にアクセスして自動デプロイを行うには、認証用のサービストークンが必要です。

---

## SLACK_SERVICE_TOKEN の管理

### サービストークンとは

`SLACK_SERVICE_TOKEN` は、CI/CD 環境から Slack CLI を非対話的に操作するための **マシントークン** です。通常の `slack login` による認証はブラウザでの対話操作を必要としますが、GitHub Actions のようなヘッドレス環境ではブラウザ操作ができません。サービストークンを使うことで、この制約を回避できます。

サービストークンには、Slack CLI が必要とするすべての操作権限（アプリのデプロイ、Trigger の管理、ログの閲覧など）が含まれています。つまり、このトークンが漏洩するとアプリの改ざんやデータの閲覧が可能になるため、厳重に管理する必要があります。

### トークンの取得

サービストークンは以下のコマンドで取得できます。

```bash
slack auth token
```

このコマンドは、現在認証済みのワークスペースに対するサービストークンを出力します。あるいは、Slack の管理画面（ https://api.slack.com/apps ）からアプリの設定ページにアクセスし、「Install App」セクションで Bot User OAuth Token を確認することもできます。

出力されたトークンは、次のステップで GitHub Secrets に登録するまで安全な場所に一時保管してください。クリップボードにコピーした後は、ターミナルの履歴からコマンドの出力を削除することをお勧めします。

### GitHub Secrets への登録

取得したトークンを GitHub リポジトリの Secrets に登録します。以下の手順で設定してください。

1. GitHub リポジトリのページを開く
2. **Settings** タブをクリック
3. 左メニューの **Secrets and variables** → **Actions** を選択
4. **New repository secret** をクリック
5. Name に `SLACK_SERVICE_TOKEN` を入力
6. Secret にトークンの値を貼り付け
7. **Add secret** をクリック

登録された Secret は、GitHub Actions のワークフローから `${{ secrets.SLACK_SERVICE_TOKEN }}` として参照できます。Secret の値はログにマスクされるため、パイプラインの実行ログを他のメンバーが閲覧してもトークンが露出することはありません。

### トークン管理の鉄則

サービストークンの管理に関して、以下の原則を厳守してください。

- **絶対にコードにコミットしない**: `.env` ファイルや設定ファイルにトークンを記述し、そのままリポジトリにコミットすることは最も危険な行為です。万が一コミットしてしまった場合は、即座にトークンをローテーション（再発行・旧トークン無効化）してください。Git の履歴にはコミットが残り続けるため、`git revert` だけでは不十分です
- **`.gitignore` に `.env` を追加する**: ローカル開発で `.env` ファイルを使用する場合は、必ず `.gitignore` に含めてください
- **トークンを Slack メッセージで共有しない**: チームメンバーにトークンを渡す必要がある場合は、パスワードマネージャーや組織のシークレット管理ツールを使用してください
- **定期的にローテーションする**: サービストークンは定期的に再発行し、古いトークンを無効化する運用を推奨します

---

## 環境変数

Slack Platform では、本番環境の環境変数を `slack env` コマンドで管理できます。MyStats は現在外部サービスとの連携がないため環境変数を必要としませんが、将来の拡張やチーム内の他のプロジェクトで必要になる場面に備えて、基本的な操作を把握しておきましょう。

### 環境変数の設定

```bash
# 環境変数を追加
slack env add MY_VAR my_value
```

このコマンドは、デプロイ済みアプリの本番環境に環境変数 `MY_VAR` を値 `my_value` で設定します。設定された環境変数は、Function の実行時に `env` オブジェクトからアクセスできます。

```typescript
// Function 内での参照例
const myVar = env["MY_VAR"];
```

### 環境変数の一覧表示

```bash
# 設定済み環境変数を確認
slack env list
```

現在設定されている環境変数の名前と値の一覧が表示されます。トークンやパスワードなどの機密情報を設定している場合は、値がマスクされることはない点に注意してください。

### 環境変数の削除

```bash
# 不要になった環境変数を削除
slack env remove MY_VAR
```

### ユースケース

環境変数が活躍する典型的なシーンをいくつか紹介します。

| ユースケース | 環境変数の例 | 説明 |
|---|---|---|
| 外部 API 連携 | `OPENAI_API_KEY` | LLM を使ったテキスト分析機能の追加時 |
| 機能フラグ | `ENABLE_BETA_FEATURES` | 一部の新機能を段階的にリリースする際 |
| 設定値 | `MAX_CHANNELS_PER_USER` | ウォッチチャンネル数の上限を環境ごとに変更 |
| 通知先 | `ADMIN_CHANNEL_ID` | 管理者向けエラー通知の送信先チャンネル |

MyStats を拡張する際に、例えば収集データの AI 分析機能を追加するなら `OPENAI_API_KEY` のような外部サービスのキーを環境変数で管理することになるでしょう。環境変数を使えば、コードを変更せずに設定値を切り替えられるため、本番環境とステージング環境で異なる値を使い分けることも容易です。

---

## 運用 Tips

本番デプロイが完了したら、アプリが正常に動作し続けているかを継続的に監視する必要があります。Slack CLI には、運用に必要なモニタリングツールが一通り揃っています。

### ログの確認

本番環境のログを確認するには `slack activity` コマンドを使用します。

```bash
# 最新のログを表示
slack activity --app deployed
```

このコマンドは、Function の実行ログ、エラーメッセージ、`console.log` の出力などを時系列で表示します。直近の実行履歴が一覧で確認でき、各エントリにはタイムスタンプ、Function 名、実行結果（成功 / 失敗）が含まれます。`--app deployed` を付けることで対話選択をスキップできます。

リアルタイムでログを監視したい場合は、`--tail` フラグを使用します。

```bash
# リアルタイムでログをストリーミング
slack activity --tail --app deployed
```

`--tail` を付けると、ターミナルがログストリーミングモードに入り、新しいログエントリが発生するたびにリアルタイムで表示されます。ジョブプロセッサーが平日朝に起動している様子や、ユーザーが Link Trigger を実行した際のログを即座に確認できるため、デプロイ直後の動作確認に特に有用です。

### Datastore の確認

本番環境の Datastore に保存されているデータを確認するには、以下のコマンドを使用します。

```bash
# Datastore のデータを照会
slack datastore query '{"datastore":"collection_jobs"}' --app deployed
slack datastore query '{"datastore":"watched_channels"}' --app deployed
```

JSON 引数でデータストア名を指定し、`--app deployed` で本番環境を対象にします。収集ジョブの `status`（pending / collecting / completed / failed）や、ウォッチチャンネルの登録状況を確認する際に役立ちます。

### Trigger の確認

本番環境で有効な Trigger を一覧表示するには、以下のコマンドを使用します。

```bash
# Trigger の一覧を確認
slack trigger list --app deployed

# 特定の Trigger の詳細を確認
slack trigger info --trigger-id <Trigger ID> --app deployed
```

Link Trigger と Scheduled Trigger の両方が表示されます。もし Trigger が無効化されている場合は、再作成が必要です。

### ジョブプロセッサーの監視

MyStats の運用において最も重要な監視ポイントは、**ジョブプロセッサーが平日朝に正しく起動しているか** です。Scheduled Trigger が何らかの理由で停止すると、ユーザーが投入した収集ジョブが処理されないまま滞留してしまいます。

以下の項目を定期的にチェックすることを推奨します。

- `slack activity --app deployed` で `JobProcessorWorkflow` の実行ログが平日朝に出力されているか
- エラーログが連続して出力されていないか
- 収集ジョブの `status` が `pending` のまま長時間放置されていないか

### データのクリーンアップ

完了済みの収集ジョブは Datastore に蓄積され続けます。Datastore の容量制限に達する前に、古いジョブデータを定期的に削除することをお勧めします。

```bash
# 完了済みジョブの確認
slack datastore query
# → CollectionJobsDatastore を選択し、status = "completed" のレコードを確認

# 不要なレコードの削除
slack datastore delete
# → 対象のレコード ID を指定して削除
```

運用が安定してきたら、古いジョブの自動削除機能を `JobProcessorWorkflow` に追加することも検討できます。例えば、ジョブ処理の冒頭で「作成から 7 日以上経過した completed ジョブを削除する」といったロジックを追加すれば、手動のクリーンアップ作業を省略できます。

---

## セキュリティ考慮事項

MyStats を本番運用するにあたり、セキュリティ面での設計判断を改めて整理します。Slack Platform はマネージドな実行環境を提供しているため、従来のサーバー運用ほどのセキュリティ負担はありませんが、アプリケーションレベルでの考慮事項は依然として重要です。

### 最小権限の原則

MyStats の `botScopes` は、各機能が必要とする最小限の権限のみを要求しています。

| スコープ | 必要な機能 | 代替候補を採用しない理由 |
|---|---|---|
| `channels:history` | パブリックチャンネルのメッセージ取得 | より広範な `admin.*` スコープは不要 |
| `groups:history` | プライベートチャンネルのメッセージ取得 | Bot が参加しているチャンネルのみアクセス可能 |
| `channels:read` | チャンネル情報の取得 | 名前解決に必要な最小限の読み取り権限 |
| `groups:read` | プライベートチャンネル情報の取得 | 同上 |
| `chat:write` | サマリーメッセージの送信 | DM およびチャンネルへの投稿に使用 |
| `files:write` | JSON レポートのアップロード | `files:read` は不要なため要求しない |
| `users:read` | ユーザー名の解決 | `users:read.email` のようなセンシティブ情報は不要 |

### 外部通信の制限

`outgoingDomains: []`（空配列）により、MyStats は Slack API 以外の外部ドメインへのネットワーク通信を行いません。これは Slack Platform のサンドボックス機構によって強制されるため、たとえコードにバグがあっても、データが外部に流出するリスクを構造的に排除しています。

もし将来的に外部 API との連携が必要になった場合は、`outgoingDomains` に対象ドメインを明示的に追加する必要があります。Slack Platform はホワイトリスト方式を採用しているため、許可されていないドメインへのリクエストはブロックされます。

### DM によるデータ配信

MyStats の出力（JSON レポートとサマリーメッセージ）は、すべて **ユーザーの DM（ダイレクトメッセージ）** に配信されます。パブリックチャンネルやグループチャンネルには一切投稿しません。この設計により、以下のメリットが得られます。

- **プライバシー保護**: 個人の活動データが他のメンバーに公開されない
- **チャンネルの静粛性**: Bot の投稿でチャンネルが汚れない
- **ユーザーの自律性**: データを共有するかどうかはユーザー自身が決定する

### ユーザーデータの分離

MyStats では、各ユーザーのデータは実行ユーザーの `user_id` に紐づいて管理されています。ウォッチチャンネルの登録も、収集ジョブの作成も、すべて `user_id` をキーとしてフィルタリングされるため、あるユーザーが別のユーザーのデータにアクセスすることはできません。

この分離は、Datastore のクエリ条件（`where` 句）によって実現されています。マルチテナントアプリケーションにおけるデータ分離の基本パターンですが、Slack Platform のコンテキストでは `inputs.interactivity.interactor.id` から確実に実行ユーザーの ID を取得できるため、なりすましのリスクも低くなっています。

### シークレットの非保持

MyStats のコードベースには、API キー、トークン、パスワードなどの機密情報は一切含まれていません。Slack API へのアクセスは SDK が内部的にハンドルするため、開発者がトークンを明示的に扱う必要はありません。CI/CD で使用するサービストークンも GitHub Secrets で管理し、コードにはコミットしません。

---

## まとめ

本章では、MyStats アプリを本番環境にデプロイし、運用可能な状態にするまでの一連の手順を学びました。

**本番デプロイはシンプル**: `slack deploy` コマンドひとつで、コードのパッケージング、アップロード、設定の反映がすべて自動的に行われます。サーバー構築やインフラ設定は一切不要です。ただし、本番環境のタイムアウトが 60 秒である点と、Datastore が dev / prod で分離される点を理解しておく必要があります。

**Trigger は本番用に再作成が必要**: `slack run` で作成した Trigger は開発環境専用です。本番環境では、Link Trigger と Scheduled Trigger をそれぞれ改めて作成し、deployed のアプリインスタンスに紐づける必要があります。

**CI/CD でコード品質を担保**: GitHub Actions を使った CI/CD パイプラインにより、フォーマットチェック、リント、型検査、テストを自動実行し、すべてパスしたコードだけが本番にデプロイされる仕組みを構築しました。

**モニタリングは `slack activity`**: 本番環境のログは `slack activity` コマンドで確認できます。特に、ジョブプロセッサーが平日朝に正常に起動しているかを定期的にチェックすることが重要です。

### プロジェクトの最終ファイル構成

MyStats プロジェクトの完成形を、ファイル構成で振り返ります。

```
mystats-app/
├── manifest.ts                          # アプリマニフェスト（最終形）
├── deno.jsonc                           # Deno 設定
├── LICENSE
├── README.md
├── .gitignore
├── assets/
│   └── default_new_app_icon.png         # アプリアイコン
├── datastores/
│   ├── watched_channels.ts              # ウォッチチャンネル Datastore
│   └── collection_jobs.ts               # 収集ジョブ Datastore
├── types/
│   ├── index.ts                         # 型の re-export エントリーポイント
│   ├── job.ts                           # JobStatus 定数 / CollectionJob 型
│   └── errors.ts                        # SlackErrorCode 定数
├── functions/
│   ├── manage_channels.ts               # チャンネル管理
│   ├── manage_channels_test.ts          # チャンネル管理テスト
│   ├── start_collection.ts              # 収集開始
│   ├── start_collection_test.ts         # 収集開始テスト
│   ├── process_job_step.ts              # ジョブステップ処理
│   ├── process_job_step_test.ts         # ジョブステップテスト
│   ├── export_data.ts                   # データエクスポート
│   └── export_data_test.ts              # エクスポートテスト
├── workflows/
│   ├── channel_manage_workflow.ts       # チャンネル管理ワークフロー
│   ├── collect_workflow.ts              # 収集ワークフロー
│   └── job_processor_workflow.ts        # ジョブプロセッサーワークフロー
├── triggers/
│   ├── channel_manage_trigger.ts        # Link Trigger（チャンネル管理）
│   ├── collect_trigger.ts               # Link Trigger（データ収集）
│   ├── job_processor_trigger.ts         # Scheduled Trigger（平日朝の定期実行）
│   └── job_processor_manual_trigger.ts  # Link Trigger（E2E テスト用手動実行）
├── utils/
│   ├── period_resolver.ts               # 期間解決ユーティリティ
│   ├── period_resolver_test.ts          # 期間解決テスト
│   ├── stats_aggregator.ts              # 活動データ抽出
│   ├── stats_aggregator_test.ts         # 活動データ抽出テスト
│   ├── json_builder.ts                  # JSON レポート生成
│   ├── json_builder_test.ts             # JSON レポートテスト
│   ├── file_uploader.ts                 # ファイルアップロード
│   ├── file_uploader_test.ts            # アップロードテスト
│   ├── stats_helpers.ts                 # 統計の合計計算
│   ├── message_formatter.ts             # メッセージフォーマット
│   └── message_formatter_test.ts        # フォーマットテスト
└── test_utils/
    ├── fixtures.ts                      # モックデータ生成
    └── mock_fetch.ts                    # fetch スタブ
```

> **今後の拡張**: GitHub Actions による CI/CD パイプライン（`.github/workflows/deploy.yml`）を追加すると、`main` ブランチへのプッシュで自動デプロイが実行できます。

全 10 章を通じて、Slack Platform（Deno SDK）の主要な概念と API を網羅的に学びながら、実用的なアプリケーションを完成させることができました。Custom Function によるロジック実装、Workflow によるオーケストレーション、Trigger によるイベント駆動、Datastore による永続化、そして本章で学んだ本番デプロイと CI/CD。これらの知識は、MyStats に限らず、あらゆる Slack Platform アプリの開発に応用できます。

MyStats は本番環境で稼働を開始しました。チームメンバーに Link Trigger の URL を共有し、日々の活動データを可視化する価値を体験してもらいましょう。

次の付録では、本書で使用した Slack CLI コマンドと API のリファレンスをまとめます。開発中に「あのコマンドはどう打つんだっけ」と思ったときに、すぐに参照できるチートシートとしてご活用ください。
