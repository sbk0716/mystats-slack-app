// ──────────────────────────────────────────────
// ファイルアップローダー
// JSON レポートファイルを Slack にアップロードし、ユーザー DM に送信する
// 2段階のフォールバック機構を持つ:
//   方法1: files.getUploadURLExternal API を使用（推奨）
//   方法2: 失敗時はコードブロックとして DM に送信
// ──────────────────────────────────────────────

/**
 * JSON ファイルを Slack にアップロードし、ユーザーの DM に送信する
 *
 * @param client Slack API クライアント
 * @param userId 送信先ユーザーの Slack ID
 * @param filename ファイル名（例: mystats_U12345_20240101_20240107.json）
 * @param content ファイルの内容（JSON 文字列）
 */
export async function uploadFileToSlack(
  // deno-lint-ignore no-explicit-any
  client: any,
  userId: string,
  filename: string,
  content: string,
): Promise<void> {
  // ── 方法1: files.getUploadURLExternal を使用したアップロード ──
  // Slack の新しいファイルアップロード API を使用（3ステップ）
  try {
    // ファイル内容を UTF-8 バイト列に変換（アップロード URL に POST するため）
    const contentBytes = new TextEncoder().encode(content);

    // Step 1: Slack にアップロード URL を要求
    const urlRes = await client.files.getUploadURLExternal({
      filename, // アップロードするファイル名
      length: contentBytes.length, // ファイルサイズ（バイト単位）
    });
    if (!urlRes.ok) throw new Error(`Step 1 失敗: ${urlRes.error}`);

    // Step 2: 取得した URL にファイル内容を POST
    const putRes = await fetch(urlRes.upload_url, {
      method: "POST",
      body: contentBytes,
    });
    if (!putRes.ok) throw new Error(`Step 2 失敗: HTTP ${putRes.status}`);

    // Step 3: アップロードを完了させる（channel_id なしでファイルだけ作成）
    const completeRes = await client.files.completeUploadExternal({
      files: [{ id: urlRes.file_id, title: filename }],
    });
    if (!completeRes.ok) throw new Error(`Step 3 失敗: ${completeRes.error}`);

    // アップロード完了後、ファイルの permalink（永続URL）を DM で送信
    const permalink = completeRes.files?.[0]?.permalink;
    if (permalink) {
      await client.chat.postMessage({
        channel: userId, // ユーザー ID を指定すると DM になる
        text: `📎 レポートファイル: ${permalink}`,
      });
      return; // 成功したので終了
    }
  } catch (e) {
    // アップロード失敗時はフォールバックに移行
    console.error("ファイルアップロードに失敗、フォールバック実行:", e);
  }

  // ── 方法2: フォールバック — JSON をコードブロックとして DM に送信 ──
  // ファイルアップロードが使えない場合の代替手段
  // 3000文字を超える場合は切り詰めて送信（Slack メッセージの文字数制限対策）
  const truncated = content.length > 3000
    ? content.substring(0, 3000) + "\n... (truncated)"
    : content;

  await client.chat.postMessage({
    channel: userId,
    text: `📎 \`${filename}\`\n\`\`\`${truncated}\`\`\``, // コードブロックで囲んで表示
  });
}
