# Slack Platform実践入門: Deno SDKで作る振り返りBot

Slack Platform（Deno SDK）で、自分の Slack 活動データを収集・振り返りに活用するアプリ「MyStats」を段階的に構築します。Hello World から始めて、レートリミットを考慮した非同期ジョブ処理まで実装します。

## 学べること

- Slack Platform の全体像と Bolt SDK との違い
- Custom Function の作成・テスト・Workflow Builder 連携
- 4 種類の Trigger（Link / Scheduled / Event / Webhook）の使い分け
- Datastore による設定データの永続化
- `conversations.history` API によるメッセージ収集
- 3 ステップのファイルアップロードと JSON エクスポート
- Scheduled Trigger を活用した非同期ジョブキューパターン
- 本番デプロイ・CI/CD・実践的な Tips

## 対象読者

- Slack ワークスペースの管理権限を持つ開発者
- TypeScript の基礎知識がある方（Slack Bot の開発経験は不問）

## 前提知識

- TypeScript / JavaScript の基本構文
- ターミナルと Git の基本操作

---

# 免責事項

本書は執筆時点（2026 年 3 月）の情報に基づいています。Slack Platform のアップデートにより動作が変わる可能性があるため、最新の公式ドキュメントをご確認ください。

本書の構成・コードは**学習目的**であり、本番利用にはセキュリティ・監視・エラーハンドリング等の追加考慮が必要です。本書の情報はご自身の責任でご利用ください。
