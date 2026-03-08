# 開発環境構築

**目的**: Deno・Slack CLI・VSCode 拡張をインストールし、Slack Platform でアプリ開発を始められる状態にする

前章では Slack Platform の全体像と、本書で構築する MyStats アプリの完成形を確認しました。この章では、実際にコードを書き始める前に必要な開発環境を一つずつセットアップしていきます。すべての手順は macOS / Windows の両方に対応しています。

---

## この章で準備するもの

本章で導入するツールと、それぞれの役割を一覧にまとめます。

| ツール               | 用途                  | バージョン                   |
| -------------------- | --------------------- | ---------------------------- |
| Deno                 | TypeScript ランタイム | 2.x 以上（1.x でも動作可能） |
| Slack CLI            | アプリ管理・デプロイ  | 3.x 以上                     |
| VSCode + Deno 拡張   | エディタ・コード補完  | 最新                         |
| Slack ワークスペース | 開発・テスト環境      | 有料プラン or サンドボックス |

上から順にインストールしていきます。最後に `slack doctor` コマンドで全体の整合性を確認し、開発を始められる状態にします。

---

## Deno のインストール

### Deno とは

Deno は、Node.js の作者である Ryan Dahl が「Node.js の設計上の後悔」を踏まえてゼロから開発した JavaScript / TypeScript ランタイムです。Slack Platform が Deno を採用している理由は、主に次の 3 つです。

- **TypeScript ネイティブ対応** — `tsc` や `ts-node` なしに `.ts` ファイルをそのまま実行できる
- **セキュリティファースト** — ネットワーク・ファイルシステムへのアクセスは明示的な許可が必要
- **ビルトインツールチェーン** — フォーマッタ・リンタ・テストランナーが標準搭載されている

Slack Platform の Custom Function は Deno 上で動作するため、Deno のインストールは必須です。

### macOS / Linux

**方法 1: Homebrew（macOS 推奨）**

macOS では Homebrew を使うのが最も簡単です。

```bash
brew install deno
```

**方法 2: 公式インストーラ**

```bash
curl -fsSL https://deno.land/install.sh | sh
```

インストーラが `$HOME/.deno/bin` にバイナリを配置します。インストール完了時に表示される PATH 設定の案内に従い、シェルの設定ファイルに追記してください。

```bash
# .zshrc または .bashrc に追記
export DENO_INSTALL="$HOME/.deno"
export PATH="$DENO_INSTALL/bin:$PATH"
```

設定を反映するため、ターミナルを再起動するか `source ~/.zshrc` を実行します。

### Windows

PowerShell を管理者権限で開き、以下を実行します。

```powershell
irm https://deno.land/install.ps1 | iex
```

インストーラが自動的に PATH を設定します。PowerShell を再起動した後、次のステップに進んでください。

### インストール確認

```bash
deno --version
```

以下のようにバージョン情報が表示されれば成功です。

```
deno 2.7.3 (stable, release, aarch64-apple-darwin)
v8 14.6.202.6-rusty
typescript 5.9.2
```

> **Note**: 本書の動作確認は Deno 2.7.3 で行っています。Slack Platform は Deno 1.x / 2.x の両方で動作します。最新版をインストールして問題ありません。

---

## Slack CLI のインストール

Slack CLI は、Slack Platform アプリのプロジェクト作成・ローカル開発・デプロイを一元管理するコマンドラインツールです。従来の Bolt SDK 開発では Heroku や AWS にデプロイする手順を自分で構築する必要がありましたが、Slack CLI を使えば `slack deploy` の一コマンドで Slack のマネージド基盤にデプロイできます。

### macOS / Linux

```bash
curl -fsSL https://downloads.slack-edge.com/slack-cli/install.sh | bash
```

インストーラが `/usr/local/bin/slack`（macOS）または `$HOME/.slack/bin/slack`（Linux）にバイナリを配置します。

### Windows

Windows では `winget` を使う方法が最も簡単です。

```powershell
winget install SlackTechnologies.SlackCLI
```

`winget` が利用できない環境では、PowerShell インストーラを使用します。

```powershell
irm https://downloads.slack-edge.com/slack-cli/install-windows.ps1 | iex
```

### インストール確認

```bash
slack version
```

```
Using slack v3.14.0
```

バージョン 3.x 以上が表示されれば成功です。

### ワークスペースへのログイン

Slack CLI をインストールしたら、開発に使用するワークスペースに接続します。

```bash
slack login
```

このコマンドを実行すると、ターミナルにスラッシュコマンドが表示されます。

```
📋 Run the following slash command in any Slack channel or DM
   This will open a modal with user permissions for you to approve
   Once approved, a challenge code will be generated in Slack

/slackauthticket XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX

? Enter challenge code
```

認証フローは次のように進みます。

1. ターミナルに表示された `/slackauthticket ...` コマンドをコピーする
2. Slack ワークスペースの任意のチャンネルまたは DM にこのコマンドを貼り付けて送信する
3. 表示されるモーダルで権限を確認し「確認」をクリックする
4. Slack 上に **チャレンジコード**（8 文字の英数字、例: `aBcDeFgH`）が表示される
5. このチャレンジコードをターミナルの `Enter challenge code` プロンプトに入力する
6. 認証成功のメッセージが表示される

```
🔑 You've successfully authenticated!
   Authorization data was saved to ~/.slack/credentials.json
```

この認証によって、Slack CLI はワークスペースに対するアプリの作成・管理権限を持つトークンをローカルに保存します。保存先の `~/.slack/credentials.json` は以下のような構造になっています。

```json
// ~/.slack/credentials.json（実際の値はマスクしています）
{
  "E0XXXXXXXXX": {
    "token": "xoxe.xoxp-1-xxxxxxxx...",
    "team_domain": "your-sandbox",
    "team_id": "E0XXXXXXXXX",
    "enterprise_id": "E0XXXXXXXXX",
    "user_id": "U0XXXXXXXXX",
    "last_updated": "2026-03-08T01:16:40.749046+09:00",
    "refresh_token": "xoxe-1-xxxxxxxx...",
    "exp": 1772943400,
    "is_enterprise_install": true
  }
}
```

| フィールド | 説明 |
| --- | --- |
| `token` | Slack API へのアクセスに使用する OAuth トークン。`xoxe.xoxp-` プレフィックスは Enterprise Grid 環境のユーザートークンを示す |
| `team_domain` | ワークスペースのドメイン名 |
| `team_id` / `enterprise_id` | Organization ID（`E0...`）。第 1 章の組織階層を参照 |
| `user_id` | 認証したユーザーの ID（`U0...`） |
| `refresh_token` | トークンの自動更新に使用。Slack CLI が透過的に管理するため、開発者が意識する必要はない |
| `exp` | トークンの有効期限（Unix タイムスタンプ） |

> **Warning**: `credentials.json` には認証トークンが平文で保存されています。このファイルを Git リポジトリにコミットしたり、他人と共有したりしないでください。`slack create` で生成される `.gitignore` にはこのパスは含まれませんが、`credentials.json` はホームディレクトリの `~/.slack/` 配下にあるため、通常はリポジトリ外です。

### 接続状態の確認

```bash
slack auth list
```

```
myworkspace (Team ID: T0123456789)
User ID: U0123456789
Last updated: 2026-03-05 10:00:00 +09:00
Authorization Level: Workspace
```

ワークスペース名とユーザー ID が表示されれば、接続は完了です。複数のワークスペースに接続している場合は、すべてのワークスペースがリスト表示されます。

---

## VSCode Deno 拡張の設定

Slack Platform 開発では、TypeScript の型補完と import 解決を正しく動作させるために、VSCode の Deno 拡張が事実上必須です。この拡張なしでは、Deno 固有の `import` 構文（URL インポート・Import Map）が VSCode のデフォルト TypeScript エンジンでエラー扱いになり、開発体験が著しく低下します。

### 拡張のインストール

1. VSCode のサイドバーで **Extensions**（`Cmd+Shift+X` / `Ctrl+Shift+X`）を開く
2. 検索欄に `deno` と入力する
3. **Deno**（発行者: `denoland`）をインストールする

### プロジェクト設定

Deno 拡張はグローバルに有効化すると Node.js プロジェクトに干渉するため、**プロジェクト単位で有効化**するのが推奨です。`slack create` コマンドでプロジェクトを作成すると、`.vscode/settings.json` が以下の内容で自動生成されます。

```json
{
  "deno.enable": true,
  "deno.lint": true,
  "deno.suggest.imports.hosts": {
    "https://deno.land": false
  },
  "[typescript]": {
    "editor.formatOnSave": true,
    "editor.defaultFormatter": "denoland.vscode-deno"
  },
  "editor.tabSize": 2
}
```

各設定項目の意味は次のとおりです。

| 設定                         | 説明                                                       |
| ---------------------------- | ---------------------------------------------------------- |
| `deno.enable`                | このプロジェクトで Deno 拡張を有効化する                   |
| `deno.lint`                  | `deno lint` によるリアルタイム警告を表示する               |
| `deno.suggest.imports.hosts` | `deno.land` からの自動インポート補完を無効化する           |
| `[typescript]`               | TypeScript ファイルの保存時に `deno fmt` で自動整形する    |
| `editor.tabSize`             | インデント幅を 2 スペースに設定する                        |

### なぜこの設定が重要なのか

Slack Platform のプロジェクトでは、`deno.json` に定義された **Import Map** を使って依存関係を解決します。たとえば、次のような import 文があるとします。

```typescript
import { DefineFunction } from "deno-slack-sdk/mod.ts";
```

これは `deno.json` の `imports` フィールドで定義された URL にマッピングされます。Deno 拡張が有効でないと、VSCode はこのパスを解決できず、赤い波線が大量に表示されてしまいます。`deno.enable: true` を設定することで、Import Map を通じた正しいパス解決・型チェック・コード補完が動作するようになります。

---

## Developer Program サンドボックスの取得

Slack Platform でアプリを開発・テストするには、**有料プラン（Pro 以上）のワークスペース**が必要です。個人開発や学習目的で有料プランのワークスペースを用意するのはハードルが高いため、Slack は **Developer Program** を通じて無料のサンドボックスワークスペースを提供しています。

### Developer Program とは

Developer Program に登録すると、Slack Platform の全機能が利用できる**サンドボックスワークスペース**が付与されます。このワークスペースは、本番ワークスペースと同等の機能を持ちながら、テスト・開発専用の隔離された環境として動作します。

サンドボックスの特徴は以下のとおりです。

- **無料** — 有料プランの機能（Workflow Builder、Custom Function 等）がすべて利用可能
- **隔離環境** — 本番ワークスペースに影響を与えずにアプリの開発・テストができる
- **再作成可能** — 一定期間アクティビティがないと自動的に非アクティブ化されるが、再登録で復元できる

### 登録手順

1. ブラウザで [https://api.slack.com/developer-program](https://api.slack.com/developer-program) にアクセスする
2. **「Join the Slack Developer Program」** をクリックする
3. Slack アカウントでログインする（既存アカウントまたは新規作成）
4. Developer Program の利用規約に同意する
5. サンドボックスワークスペースが自動的に作成される

登録が完了すると、`your-name-sandbox` のような名前のワークスペースが作成されます。このワークスペースに `slack login` で接続してください。

> **Note**: サンドボックスワークスペースは一定期間（おおよそ数週間）アクティビティがないと非アクティブになります。非アクティブ化された場合は、同じ手順で再登録すれば新しいサンドボックスが作成されます。本書のハンズオンを進める際は、定期的にアクセスしておくと安心です。

### 既に有料プランのワークスペースがある場合

所属する組織の Slack ワークスペースが Pro / Business+ / Enterprise Grid プランであれば、そのワークスペースでも開発が可能です。ただし、ワークスペース管理者がアプリのインストールを許可している必要があります。組織のポリシーで制限されている場合は、Developer Program のサンドボックスを利用してください。

---

## 動作確認: slack doctor

すべてのツールをインストールしたら、`slack doctor` コマンドで環境全体の整合性を確認します。このコマンドは、Slack CLI・Deno・認証状態などをまとめてチェックし、問題があれば警告を表示してくれる診断ツールです。

```bash
slack doctor
```

以下のような出力が表示されます（プロジェクトディレクトリで実行した場合）。

```
SYSTEM

    ✔ Operating System
    ✔ Git

SLACK

    ✔ CLI (this tool for building Slack apps)
        Version: 3.14.0

    ✔ Configurations (any adjustments to settings)

    ✔ Credentials (your Slack authentication)
        Team domain: your-workspace
        Team ID: TXXXXXXXXXX
        User ID: UXXXXXXXXXX
        Token status: Valid

PROJECT

    ✔ Configurations (your project's CLI settings)

    ✔ Runtime (foundations for the application)
        deno: 2.x.x
        typescript: 5.x.x

    ✔ Dependencies (requisites for development)
        deno_slack_sdk: 2.x.x
        deno_slack_api: 2.x.x
        deno_slack_hooks: 1.x.x

Errors: 0
```

出力は **SYSTEM**・**SLACK**・**PROJECT** の 3 セクションに分かれています。各チェック項目の意味は次のとおりです。

| セクション | チェック項目   | 確認内容                                                           |
| ---------- | -------------- | ------------------------------------------------------------------ |
| SYSTEM     | Operating System / Git | OS とバージョン管理ツールが利用可能か                    |
| SLACK      | CLI            | Slack CLI が正しくインストールされているか                          |
| SLACK      | Credentials    | `slack login` による認証が完了し、トークンが有効か                 |
| PROJECT    | Runtime        | Deno・TypeScript のバージョン                                      |
| PROJECT    | Dependencies   | Slack SDK の依存パッケージが正しく解決されているか                 |

**すべての項目に `✔` が付き、`Errors: 0` と表示されれば、開発を始める準備が整っています。**

> **Note**: PROJECT セクションは、Slack Platform プロジェクトのディレクトリ内で実行した場合のみ表示されます。任意のディレクトリで実行すると SYSTEM と SLACK のみが表示されます。

もしいずれかの項目でエラーが出た場合は、次のトラブルシューティングを参照してください。

---

## トラブルシューティング

環境構築で遭遇しやすい問題と、その対処法をまとめます。

| 症状                                                      | 原因                                                   | 対処法                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `slack login` でブラウザが開かない                        | ヘッドレス環境やリモート接続                           | `slack login --no-browser` を使い、表示された URL を手動でブラウザに貼り付ける        |
| `deno: command not found`                                 | PATH が設定されていない                                | シェル設定ファイル（`.zshrc` / `.bashrc`）に PATH を追記し、`source` で再読み込みする |
| `Permission denied` で CLI が実行できない                 | バイナリに実行権限がない                               | `chmod +x /usr/local/bin/slack` で実行権限を付与する                                  |
| ワークスペースに接続できない                              | 無料プランのワークスペース                             | Slack Platform は有料プランが必要。Developer Program でサンドボックスを取得する       |
| VSCode で import エラーが大量に出る                       | Deno 拡張が無効                                        | `.vscode/settings.json` で `"deno.enable": true` を設定し、VSCode をリロードする      |
| `slack deploy` で認証エラー                               | トークンの期限切れ                                     | `slack logout` → `slack login` で再認証する                                           |
| Deno のバージョンが古い                                   | 手動インストール時のバージョン固定                     | `deno upgrade` で最新版にアップデートする                                             |
| `deno test` や `deno cache` で `UnknownIssuer` SSL エラー | 企業プロキシ（Netskope 等）による SSL インスペクション | `DENO_CERT` 環境変数で CA 証明書を指定する（後述）                                    |

### PATH 設定の詳細（macOS / Linux）

Deno や Slack CLI のインストール後に `command not found` が発生する場合は、PATH が正しく設定されていません。使用しているシェルに応じて、以下を確認してください。

```bash
# 使用中のシェルを確認
echo $SHELL

# zsh の場合（macOS デフォルト）
echo 'export DENO_INSTALL="$HOME/.deno"' >> ~/.zshrc
echo 'export PATH="$DENO_INSTALL/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc

# bash の場合
echo 'export DENO_INSTALL="$HOME/.deno"' >> ~/.bashrc
echo 'export PATH="$DENO_INSTALL/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc
```

設定後、新しいターミナルウィンドウを開いて `deno --version` が動作することを確認してください。

### 企業プロキシ環境での SSL 証明書エラー（Netskope 等）

企業ネットワークで Netskope やその他の SSL インスペクションプロキシを使用している場合、`deno test` や `slack run` 実行時に以下のようなエラーが発生することがあります。

```
error: Import 'https://deno.land/x/deno_slack_sdk@2.15.2/mod.ts' failed.
    0: error sending request for url: client error (Connect): invalid peer certificate: UnknownIssuer
```

これはプロキシが SSL 通信を中間者として仲介しており、Deno がプロキシの CA 証明書を信頼していないために発生します。

**対処法**: `DENO_CERT` 環境変数にプロキシの CA 証明書ファイル（`.pem` 形式）のパスを指定します。

```bash
# 一時的に指定する場合
DENO_CERT=/path/to/nscacert.pem deno test --allow-read
DENO_CERT=/path/to/nscacert.pem slack run

# シェル設定ファイルに永続化する場合（.zshrc / .bashrc に追記）
export DENO_CERT="/path/to/nscacert.pem"
```

CA 証明書ファイルの場所は、IT 管理者に問い合わせるか、Node.js 用に設定されている `NODE_EXTRA_CA_CERTS` 環境変数のパスを確認してください。

```bash
# Node.js 用の証明書設定を確認
echo $NODE_EXTRA_CA_CERTS
```

> **Note**: `DENO_CERT` は `deno` コマンド自体と、`slack run` / `slack deploy` 内部で呼ばれる Deno プロセスの両方に影響します。企業ネットワーク環境では `.zshrc` に永続化しておくことを推奨します。

---

## まとめ

この章では、Slack Platform 開発に必要な環境を構築しました。以下のチェックリストで、すべてが揃っているか最終確認してください。

- [ ] **Deno** がインストールされ、`deno --version` でバージョンが表示される
- [ ] **Slack CLI** がインストールされ、`slack version` で 3.x 以上が表示される
- [ ] **VSCode Deno 拡張** がインストールされ、プロジェクト設定が準備されている
- [ ] **Slack ワークスペース**（有料プランまたは Developer Program サンドボックス）に `slack login` で接続済み
- [ ] **`slack doctor`** の全項目が正常

すべてにチェックが付いたら、開発環境の構築は完了です。

次の章では、いよいよ最初の Slack Platform アプリを作成します。`slack create` コマンドでプロジェクトを生成し、Hello World レベルの Custom Function を書いて `slack run`（ローカル開発モード）で動かすところまでを体験します。
