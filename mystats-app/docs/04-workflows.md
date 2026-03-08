# Workflow と Function の関係

## ワークフロー構成図

以下の図は、3 つのワークフローそれぞれが内部でどのステップ（Function）を実行するかを示しています。チャンネル管理とデータ収集は「フォーム → 処理 → DM 通知」の 3 ステップ構成、ジョブ処理は単一ステップ構成です。

```mermaid
flowchart LR
    subgraph W1["channel_manage_workflow"]
        direction TB
        S1A[Step1: OpenForm] -->|操作選択| S1B[Step2: ManageChannelsFunction]
        S1B -->|結果メッセージ| S1C[Step3: SendDm]
    end

    subgraph W2["collect_workflow"]
        direction TB
        S2A[Step1: OpenForm] -->|期間選択| S2B[Step2: StartCollectionFunction]
        S2B -->|結果メッセージ| S2C[Step3: SendDm]
    end

    subgraph W3["job_processor_workflow"]
        direction TB
        S3A[Step1: ProcessJobStepFunction]
    end
```

## 各ワークフローの詳細

### 1. channel_manage_workflow（チャンネル管理）

| ステップ | 関数 | 説明 |
|---|---|---|
| Step 1 | `OpenForm`（組み込み） | 操作選択（追加/削除/一覧）+ 対象チャンネル |
| Step 2 | `ManageChannelsFunction` | 選択された操作を実行 |
| Step 3 | `SendDm`（組み込み） | 結果をユーザー DM に送信 |

### 2. collect_workflow（データ収集）

| ステップ | 関数 | 説明 |
|---|---|---|
| Step 1 | `OpenForm`（組み込み） | 期間選択（今日/今週/カスタム） |
| Step 2 | `StartCollectionFunction` | ジョブレコードを作成し進捗メッセージを送信 |
| Step 3 | `SendDm`（組み込み） | 受付確認メッセージを送信 |

### 3. job_processor_workflow（ジョブ処理）

| ステップ | 関数 | 説明 |
|---|---|---|
| Step 1 | `ProcessJobStepFunction` | 未処理ジョブを取得し、全チャンネルを処理 |

このワークフローは入力パラメータを持ちません。処理対象のジョブは Datastore から `PENDING` / `COLLECTING` ステータスで検索します。
