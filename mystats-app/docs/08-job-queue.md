# ジョブキューの仕組み

## 概要

MyStats は Slack Platform の Datastore をジョブキューとして利用し、データ収集を非同期で処理します。Slack API のレートリミットやタイムアウト制約に対応するため、ジョブを段階的に処理する設計です。

## ジョブ処理フロー

以下のフローチャートは、ProcessJobStepFunction の処理全体を詳細に示しています。ジョブの検索 → タイムアウト判定 → チャンネルごとのメッセージ収集ループ → ページネーション → レートリミット対応 → レポート生成までの分岐を網羅しています。

```mermaid
flowchart TD
    A[ProcessJobStep 起動] -->|Datastore 検索| B{PENDING/COLLECTING のジョブあり?}
    B -->|なし| C[処理なし: processed=false]
    B -->|あり| D{24時間超過?}
    D -->|超過| E[FAILED に更新 + タイムアウト通知]
    D -->|OK| F{ステータス = PENDING?}
    F -->|はい| G[COLLECTING に更新]
    F -->|いいえ| H[チャンネル処理ループ開始]
    G --> H

    H --> I[conversations.history API 呼び出し]
    I -->|成功| J[統計情報を抽出・蓄積]
    I -->|channel_not_found / not_in_channel / is_archived| K[このチャンネルをスキップ]
    I -->|ratelimited| L[指数バックオフでリトライ]
    I -->|その他のエラー| M[FAILED に更新 + エラー通知]

    J --> N{次のページあり?}
    N -->|あり: cursor あり| O[1秒待機して次のページ]
    O --> I
    N -->|なし| P[チャンネル完了]
    K --> P

    P --> Q{全チャンネル処理済み?}
    Q -->|いいえ| R[Datastore に途中経過を保存 + 進捗通知]
    R --> H
    Q -->|はい| S[レポート生成 + アップロード + 完了通知]
    S --> T[COMPLETED に更新]

    L --> U{リトライ上限?}
    U -->|未満| I
    U -->|到達| M
```

## 設計上のポイント

### 1回の呼び出しで全チャンネルを処理

ProcessJobStepFunction は1回の呼び出しで対象ジョブの全チャンネルを処理します。各チャンネルの処理完了時に Datastore に途中経過を保存するため、途中で失敗しても次回の呼び出しで続きから再開できます。

### 途中経過の保存

各チャンネルの処理完了後に以下を Datastore に保存します:
- `current_channel_index`: 次に処理するチャンネルのインデックス
- `completed_stats`: 処理完了したチャンネルの統計配列
- `partial_stats`: 処理中チャンネルの途中統計

### タイムアウト管理

ジョブ作成から24時間を超えた場合、自動的に FAILED にしてユーザーに通知します。これにより、何らかの原因で完了しないジョブが永久に残ることを防ぎます。
