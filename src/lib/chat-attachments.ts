import { CHAT_ATTACHMENT_RETENTION_MS, MAX_CHAT_FILE_BYTES } from "./chat-attachment-types";
import { db } from "./db";

export type ChatFile = { name: string; type: string; data: Buffer };

export function chatFileName(name: string) {
  return name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim().slice(-180) || "lampiran";
}

export function expiresAfterMessage(timestamp: Date) {
  return new Date(timestamp.getTime() + CHAT_ATTACHMENT_RETENTION_MS).toISOString();
}

export async function downloadChatFile(response: Response, name?: string): Promise<ChatFile | null> {
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  if (Number(response.headers.get("content-length")) > MAX_CHAT_FILE_BYTES) {
    await reader.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_CHAT_FILE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!length) return null;
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() || "application/octet-stream";
  if (type === "text/html" || type === "image/svg+xml") return null;
  const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf", "video/mp4": "mp4", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/mpeg": "mp3" };
  const extension = extensions[type];
  return { name: chatFileName(name || (extension ? `lampiran.${extension}` : "lampiran")), type, data: Buffer.concat(chunks, length) };
}

export async function purgeExpiredChatAttachments() {
  const sql = db();
  const [result] = await sql`WITH cleared AS (${expiredChatAttachments(sql)})
    SELECT count(*)::int AS removed FROM cleared`;
  return Number(result.removed);
}

export function expiredChatAttachments(sql: ReturnType<typeof db>) {
  return sql`UPDATE chat_attachments SET file_data = NULL, file_name = NULL, mime_type = NULL
    WHERE expires_at <= now() AND file_data IS NOT NULL RETURNING id`;
}
