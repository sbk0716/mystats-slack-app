# Slack Platform実践入門 ― MyStats

Slack Platform（Deno SDK）を使って、自分の Slack 活動データを収集・振り返りに活用するアプリ「MyStats」を段階的に構築する Zenn 本と、そのソースコードです。

## ディレクトリ構成

```
├── books/          Zenn 本（全13章 + 付録）
├── hello-app/      第3章の Hello World アプリ（初期状態）
└── mystats-app/    完成版 MyStats アプリ
```

### books/

Zenn GitHub 連携用の書籍ディレクトリです。Slack Platform のコア概念（Function / Workflow / Trigger / Datastore）を一つずつ学びながら、Hello World から本格的な振り返りアプリを完成させます。

### hello-app/

`slack create` で生成した初期テンプレートです。第3章「Hello World」の出発点として使います。

### mystats-app/

全章の実装が完了した MyStats アプリです。以下の機能を含みます。

- チャンネル管理（ウォッチチャンネルの追加・削除・一覧）
- メッセージ収集 + JSON エクスポート
- Scheduled Trigger による非同期ジョブキュー

## 対象読者

- Slack ワークスペースの管理権限を持つ開発者
- TypeScript の基礎知識がある方
- Slack Bot の開発経験は不問

## ライセンス

MIT
