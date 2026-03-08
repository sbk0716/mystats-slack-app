# データエクスポートフロー

## ExportDataFunction のフロー

`export_data.ts` は完了済みジョブのデータを再エクスポートする関数です。`process_job_step.ts` の `finishAllChannels` と類似の処理を行いますが、ジョブ ID を指定して単独で実行できます。

以下のシーケンス図は、ExportDataFunction がジョブ ID を受け取ってから JSON レポートをユーザーに届けるまでの処理順序を示しています。Datastore からジョブデータを取得し、ユーザー情報・ワークスペース情報を Slack API で補完した後、レポートを生成・アップロードします。

```mermaid
sequenceDiagram
    autonumber
    participant Caller as 呼び出し元
    participant ED as ExportDataFunction
    participant DS as collection_jobs Datastore
    participant API as Slack API
    participant User as ユーザー

    Caller->>ED: job_id を指定して呼び出し
    ED->>DS: ジョブレコードを取得
    DS-->>ED: ジョブデータを返す
    ED->>ED: completed_stats をパース
    ED->>API: users.info でユーザー名を取得
    ED->>API: auth.test でワークスペースIDを取得
    ED->>ED: JSON レポートを生成（buildJsonReport）
    ED->>ED: ファイル名を生成（buildFileName）
    ED->>API: ファイルをアップロード（uploadFileToSlack）
    API-->>User: ファイルをDMに送信
    ED->>ED: 完了サマリーを生成
    ED->>DS: ステータスを COMPLETED に更新
    ED-->>Caller: success=true, summary を返す
```

## ファイルアップロードの仕組み

ファイルアップロードは2段階のフォールバック機構を持ちます。以下のフローチャートは、3 ステップ API（getUploadURLExternal → fetch POST → completeUploadExternal）を順に試行し、いずれかのステップで失敗した場合にコードブロックへフォールバックする流れを示しています。

```mermaid
flowchart TD
    A[アップロード開始] -->|Step 1| B[files.getUploadURLExternal]
    B -->|成功| C[Step 2: fetch で URL に POST]
    B -->|失敗| F[フォールバック: コードブロックで DM 送信]
    C -->|成功| D[Step 3: files.completeUploadExternal]
    C -->|失敗| F
    D -->|成功| E[permalink を DM で送信]
    D -->|失敗| F
    F -->|3000文字超| G[内容を切り詰めて送信]
    F -->|3000文字以下| H[全文をコードブロックで送信]
```

## JSON レポートの構造

```json
{
  "meta": {
    "app_version": "1.0.0",
    "generated_at": "ISO 8601 日時",
    "user_id": "U12345",
    "user_name": "表示名",
    "workspace_id": "T12345",
    "period_from": "2024-01-01",
    "period_to": "2024-01-07",
    "watched_channels_count": 3
  },
  "summary": {
    "total_messages_sent": 50,
    "total_mentions_received": 10,
    "total_reactions_given": 15,
    "total_reactions_received": 20,
    "total_thread_participations": 8,
    "total_files_shared": 3,
    "channels_active": 2
  },
  "channels": [
    {
      "channel_name": "general",
      "messages_sent": 30,
      "activity_percentage": 60.0
    }
  ],
  "messages": [
    {
      "ts": "タイムスタンプ",
      "channel_name": "general",
      "text_preview": "先頭100文字",
      "datetime": "ISO 8601 日時"
    }
  ]
}
```
