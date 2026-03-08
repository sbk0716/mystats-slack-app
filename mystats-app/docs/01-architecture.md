# アーキテクチャ全体図

## 構成要素の関係

以下の図は、MyStats アプリの全体構成を示しています。ユーザー操作や定期実行が Trigger → Workflow → Function → Datastore / Slack API へと流れる様子を俯瞰できます。

```mermaid
flowchart TD
    U[ユーザー] -->|リンクをクリック| T1[channel_manage_trigger]
    U -->|リンクをクリック| T2[collect_trigger]
    S[Slack Platform] -->|定期実行| T3[job_processor_trigger]
    U -->|手動実行| T4[job_processor_manual_trigger]

    T1 -->|起動| W1[channel_manage_workflow]
    T2 -->|起動| W2[collect_workflow]
    T3 -->|起動| W3[job_processor_workflow]
    T4 -->|起動| W3

    W1 -->|Step1: フォーム表示| OF1[OpenForm]
    W1 -->|Step2: 実行| F1[ManageChannelsFunction]
    W1 -->|Step3: 通知| DM1[SendDm]

    W2 -->|Step1: フォーム表示| OF2[OpenForm]
    W2 -->|Step2: ジョブ作成| F2[StartCollectionFunction]
    W2 -->|Step3: 通知| DM2[SendDm]

    W3 -->|Step1: ジョブ処理| F3[ProcessJobStepFunction]

    F1 -->|読み書き| DS1[watched_channels Datastore]
    F2 -->|読み書き| DS1
    F2 -->|書き込み| DS2[collection_jobs Datastore]
    F3 -->|読み書き| DS2
    F3 -->|API呼び出し| API[Slack API - conversations.history]
    F3 -->|完了時| EXPORT[JSON レポート生成 + アップロード]
```

## レイヤー構成

| レイヤー | 役割 | 主なファイル |
|---|---|---|
| Trigger | ユーザー操作やスケジュールでワークフローを起動 | `triggers/*.ts` |
| Workflow | 処理ステップを定義・連結 | `workflows/*.ts` |
| Function | ビジネスロジックの実装 | `functions/*.ts` |
| Utility | 共通ロジック（集計・フォーマット・エクスポート） | `utils/*.ts` |
| Type | 型定義・定数 | `types/*.ts` |
| Datastore | データ永続化 | `datastores/*.ts` |
