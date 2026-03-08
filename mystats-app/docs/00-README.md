# MyStats 設計書

## アプリ概要

**MyStats** は、Slack ワークスペース上のユーザー活動統計を収集・可視化する振り返り Bot です。

ユーザーが指定したチャンネル（最大10件）のメッセージ履歴を非同期で収集し、送信メッセージ数・メンション・リアクション・スレッド参加・ファイル共有の統計を JSON レポートとして出力します。

## 設計書の構成

| ファイル | 内容 |
|---|---|
| [01-architecture.md](01-architecture.md) | アーキテクチャ全体図 |
| [02-directory-structure.md](02-directory-structure.md) | ディレクトリ構成と各ファイルの役割 |
| [03-triggers.md](03-triggers.md) | Trigger 構成（Link / Scheduled） |
| [04-workflows.md](04-workflows.md) | Workflow と Function の関係 |
| [05-datastore.md](05-datastore.md) | Datastore 設計とステータス遷移 |
| [06-data-flow-collection.md](06-data-flow-collection.md) | データ収集フロー |
| [07-data-flow-export.md](07-data-flow-export.md) | データエクスポートフロー |
| [08-job-queue.md](08-job-queue.md) | ジョブキューの仕組み |
| [09-api-constraints.md](09-api-constraints.md) | API 制約と対策 |
| [10-function-ref-core.md](10-function-ref-core.md) | 主要 Function リファレンス |
| [11-function-ref-utils.md](11-function-ref-utils.md) | ユーティリティ関数リファレンス |

## 技術スタック

- **ランタイム**: Deno（Slack Platform の標準ランタイム）
- **SDK**: deno-slack-sdk v2.15.2 / deno-slack-api v2.8.0
- **データストア**: Slack Datastore（内部的に DynamoDB）
- **テスト**: Deno 標準テスト（@std/assert, @std/testing）
