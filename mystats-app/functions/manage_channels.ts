// ──────────────────────────────────────────────
// チャンネル管理関数
// ユーザーのウォッチチャンネルを追加・削除・一覧表示する
// channel_manage_workflow の Step 2 で呼び出される
// ──────────────────────────────────────────────
import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";
import WatchedChannelsDatastore from "../datastores/watched_channels.ts";
import {
  formatChannelAdded,
  formatChannelLimitError,
  formatChannelList,
  formatChannelRemoved,
} from "../utils/message_formatter.ts";

// 1ユーザーが登録できるチャンネル数の上限
const MAX_CHANNELS = 10;

// 関数の出力型（message 文字列を返す）
type Output = { outputs: { message: string } };

// ──────────────────────────────────────────────
// ヘルパー: ユーザーの登録チャンネルを Datastore から取得する
// DynamoDB の式構文で user_id が一致するレコードを検索
// ──────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
async function queryUserChannels(client: any, userId: string) {
  return await client.apps.datastore.query({
    datastore: WatchedChannelsDatastore.name, // 検索対象のデータストア
    expression: "#uid = :uid", // DynamoDB フィルタ式
    expression_attributes: { "#uid": "user_id" }, // 属性名マッピング（予約語回避）
    expression_values: { ":uid": userId }, // 比較値のバインド
  });
}

// ──────────────────────────────────────────────
// 「追加」操作のハンドラー
// バリデーション → 重複チェック → チャンネル情報取得 → Datastore に保存
// ──────────────────────────────────────────────
async function handleAdd(
  // deno-lint-ignore no-explicit-any
  client: any,
  userId: string,
  targetChannelId?: string,
): Promise<Output> {
  // チャンネル未指定のバリデーション
  if (!targetChannelId) {
    return { outputs: { message: "追加するチャンネルを選択してください。" } };
  }

  // 現在の登録チャンネルを取得して上限・重複チェックに使う
  const existing = await queryUserChannels(client, userId);
  if (!existing.ok) {
    return {
      outputs: {
        message: `データストアの読み取りに失敗しました: ${existing.error}`,
      },
    };
  }

  // 上限チェック（MAX_CHANNELS = 10）
  if (existing.items.length >= MAX_CHANNELS) {
    return {
      outputs: { message: formatChannelLimitError(existing.items.length) },
    };
  }

  // 複合主キー: {user_id}_{channel_id} で一意性を担保
  const id = `${userId}_${targetChannelId}`;
  // 重複チェック（同じチャンネルが既に登録されていないか）
  // deno-lint-ignore no-explicit-any
  if (existing.items.some((item: any) => item.id === id)) {
    return {
      outputs: {
        message: "このチャンネルは既にウォッチ対象に登録されています。",
      },
    };
  }

  // Slack API でチャンネル情報を取得（チャンネル名を保存するため）
  const channelInfo = await client.conversations.info({
    channel: targetChannelId,
  });
  if (!channelInfo.ok) {
    return {
      outputs: {
        message: `チャンネル情報の取得に失敗しました: ${channelInfo.error}`,
      },
    };
  }

  // チャンネル名を取得（取得できない場合は ID をフォールバック）
  const channelName = channelInfo.channel?.name ?? targetChannelId;

  // Datastore にレコードを保存
  const putResp = await client.apps.datastore.put({
    datastore: WatchedChannelsDatastore.name,
    item: {
      id, // 複合主キー
      user_id: userId,
      channel_id: targetChannelId,
      channel_name: channelName,
      added_at: new Date().toISOString().split("T")[0], // 日付部分のみ（例: "2024-01-15"）
    },
  });

  if (!putResp.ok) {
    return {
      outputs: {
        message: `チャンネルの追加に失敗しました: ${putResp.error}`,
      },
    };
  }

  // 成功メッセージを返す（現在の登録数を含む）
  return {
    outputs: {
      message: formatChannelAdded(channelName, existing.items.length + 1),
    },
  };
}

// ──────────────────────────────────────────────
// 「削除」操作のハンドラー
// 複合主キーで特定のレコードを削除する
// ──────────────────────────────────────────────
async function handleRemove(
  // deno-lint-ignore no-explicit-any
  client: any,
  userId: string,
  targetChannelId?: string,
): Promise<Output> {
  // チャンネル未指定のバリデーション
  if (!targetChannelId) {
    return { outputs: { message: "削除するチャンネルを選択してください。" } };
  }

  // 複合主キーで削除対象を特定
  const id = `${userId}_${targetChannelId}`;
  const deleteResp = await client.apps.datastore.delete({
    datastore: WatchedChannelsDatastore.name,
    id,
  });

  if (!deleteResp.ok) {
    return {
      outputs: {
        message: `チャンネルの削除に失敗しました: ${deleteResp.error}`,
      },
    };
  }

  // 削除後の残りチャンネル数を取得して表示する
  const remaining = await queryUserChannels(client, userId);
  const count = remaining.ok ? remaining.items.length : "?";
  return { outputs: { message: formatChannelRemoved(count) } };
}

// ──────────────────────────────────────────────
// 「一覧」操作のハンドラー
// ユーザーの全登録チャンネルを取得してフォーマットする
// ──────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
async function handleList(client: any, userId: string): Promise<Output> {
  const channels = await queryUserChannels(client, userId);
  if (!channels.ok) {
    return {
      outputs: {
        message: `データストアの読み取りに失敗しました: ${channels.error}`,
      },
    };
  }

  return {
    outputs: {
      message: formatChannelList(
        // 表示に必要な情報（チャンネル名と登録日）だけを抽出
        // deno-lint-ignore no-explicit-any
        channels.items.map((ch: any) => ({
          channel_name: ch.channel_name,
          added_at: ch.added_at,
        })),
      ),
    },
  };
}

// ──────────────────────────────────────────────
// 関数定義（Slack プラットフォームへの登録用メタデータ）
// ワークフローから呼び出す際の入出力スキーマを定義する
// ──────────────────────────────────────────────
export const ManageChannelsFunction = DefineFunction({
  callback_id: "manage_channels_function", // ワークフローから参照される一意な ID
  title: "ウォッチチャンネルの管理",
  source_file: "functions/manage_channels.ts", // ランタイムが読み込むファイルパス
  input_parameters: {
    properties: {
      user_id: { type: Schema.slack.types.user_id }, // 操作を実行するユーザー
      operation: { type: Schema.types.string }, // 操作種別: "add" | "remove" | "list"
      target_channel_id: { type: Schema.slack.types.channel_id }, // 対象チャンネル（一覧時は不要）
    },
    required: ["user_id", "operation"],
  },
  output_parameters: {
    properties: {
      message: { type: Schema.types.string }, // 結果メッセージ（DM で送信される）
    },
    required: ["message"],
  },
});

// ──────────────────────────────────────────────
// 関数の実行ハンドラー
// operation の値に応じて適切なハンドラーにディスパッチする
// ──────────────────────────────────────────────
export default SlackFunction(
  ManageChannelsFunction,
  // deno-lint-ignore require-await
  async ({ inputs, client }) => {
    const { user_id, operation, target_channel_id } = inputs;

    // 操作に応じたハンドラーを呼び出す
    if (operation === "add") {
      return handleAdd(client, user_id, target_channel_id);
    }
    if (operation === "remove") {
      return handleRemove(client, user_id, target_channel_id);
    }
    if (operation === "list") {
      return handleList(client, user_id);
    }

    // 想定外の操作値（通常はフォームの enum で制限されるため到達しない）
    return { outputs: { message: `不明な操作です: ${operation}` } };
  },
);
