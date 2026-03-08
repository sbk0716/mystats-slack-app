# データ収集フロー

## ユーザーがデータ収集を開始してからレポートが届くまでの流れ

以下のシーケンス図は、ユーザーがリンクをクリックしてからジョブレコードが作成されるまでの前半フローを示しています。collect_trigger がワークフローを起動し、フォーム入力 → StartCollectionFunction → Datastore 書き込み → 進捗 DM 送信と進みます。

```mermaid
sequenceDiagram
    autonumber
    actor User as ユーザー
    participant CT as collect_trigger
    participant CW as collect_workflow
    participant OF as OpenForm
    participant SC as StartCollectionFunction
    participant DS as collection_jobs Datastore
    participant WC as watched_channels Datastore

    User->>CT: リンクをクリック
    CT->>CW: ワークフロー起動
    CW->>OF: 期間選択フォーム表示
    User->>OF: 期間を選択して送信
    OF->>SC: 期間・ユーザーIDを渡す
    SC->>WC: ユーザーの登録チャンネルを取得
    WC-->>SC: チャンネル一覧を返す
    SC->>DS: ジョブレコードを作成（PENDING）
    SC->>User: 進捗メッセージをDMに送信
    SC->>DS: 進捗メッセージのtsを保存
    SC-->>CW: 結果を返す
    CW->>User: 受付確認メッセージをDMに送信
```

## ジョブ処理フロー（ProcessJobStep）

以下のシーケンス図は、定期実行トリガーによって起動される後半フローを示しています。ProcessJobStepFunction が Datastore から未処理ジョブを取得し、各チャンネルの conversations.history API を呼び出してメッセージを収集、最終的に JSON レポートを生成・アップロードして完了通知を送ります。

```mermaid
sequenceDiagram
    autonumber
    participant SP as Slack Platform
    participant JW as job_processor_workflow
    participant PJ as ProcessJobStepFunction
    participant DS as collection_jobs Datastore
    participant API as Slack API
    participant User as ユーザー

    SP->>JW: 定期実行でワークフロー起動
    JW->>PJ: ジョブ処理ステップ実行
    PJ->>DS: PENDING/COLLECTING のジョブを検索
    DS-->>PJ: ジョブレコードを返す
    PJ->>PJ: タイムアウトチェック（24h）
    PJ->>DS: ステータスを COLLECTING に更新

    loop 各チャンネル
        PJ->>API: conversations.history を呼び出し
        API-->>PJ: メッセージ一覧を返す
        PJ->>PJ: 統計情報を抽出・蓄積
        PJ->>DS: 途中経過を保存
        PJ->>User: 進捗メッセージを更新
    end

    PJ->>PJ: JSON レポートを生成
    PJ->>API: ファイルをアップロード
    PJ->>User: 完了サマリーをDMに送信
    PJ->>DS: ステータスを COMPLETED に更新
```
