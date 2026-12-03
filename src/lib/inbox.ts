import { db } from "./db";
import type { Agent, Conversation, InboxMessage } from "./types";
import { expiresAfterMessage, expiredChatAttachments, type ChatFile } from "./chat-attachments";

type Row = Record<string, unknown>;
const iso = (value: unknown) => (value instanceof Date ? value : new Date(String(value))).toISOString();

function conversation(row: Row): Conversation {
  return {
    id: String(row.id), platform: row.platform as Conversation["platform"],
    contactId: String(row.contact_id), externalId: String(row.external_id),
    contactName: String(row.contact_name), username: row.username ? String(row.username) : null,
    phone: row.phone ? String(row.phone) : null,
    status: row.status as Conversation["status"],
    assignedTo: row.assigned_to ? String(row.assigned_to) : null,
    assignedName: row.assigned_name ? String(row.assigned_name) : null,
    replyReleaseAt: row.reply_release_at ? iso(row.reply_release_at) : null,
    notes: String(row.notes), unreadCount: Number(row.unread_count),
    lastMessageAt: iso(row.last_message_at),
    lastInboundAt: row.last_inbound_at ? iso(row.last_inbound_at) : null,
    lastMessagePreview: String(row.last_message_preview),
  };
}

export async function syncConversationStatuses(id?: string) {
  const sql = db();
  const [result] = await sql`WITH transitioned AS (
    UPDATE conversations SET
      status = CASE WHEN COALESCE(pending_since, reply_release_at) <= now() - interval '168 hours'
        THEN 'closed' ELSE 'pending' END,
      pending_since = CASE WHEN COALESCE(pending_since, reply_release_at) > now() - interval '168 hours'
        THEN COALESCE(pending_since, reply_release_at) END,
      assigned_to = NULL, reply_release_at = NULL, reply_send_until = NULL, updated_at = now()
    WHERE (reply_release_at <= now() OR (status = 'pending' AND pending_since <= now() - interval '168 hours'))
      AND (reply_send_until IS NULL OR reply_send_until <= now())
      AND (${id ?? null}::uuid IS NULL OR id = ${id ?? null}::uuid)
    RETURNING status
  ) SELECT count(*)::integer AS closed FROM transitioned WHERE status = 'closed'`;
  return Number(result.closed);
}

export async function listInbox() {
  const sql = db();
  await syncConversationStatuses();
  const [rows, users] = await Promise.all([
    sql`WITH cleared AS (${expiredChatAttachments(sql)})
      SELECT c.*, t.platform, t.external_id, t.name AS contact_name, t.username, t.phone,
      u.name AS assigned_name
      FROM conversations c JOIN contacts t ON t.id = c.contact_id
      LEFT JOIN app_users u ON u.id = c.assigned_to
      ORDER BY c.last_message_at DESC LIMIT 300`,
    sql`SELECT id, name, email, role FROM app_users ORDER BY name`,
  ]);
  return { conversations: rows.map(conversation), agents: users as Agent[] };
}

export async function getConversation(id: string) {
  const sql = db();
  await syncConversationStatuses(id);
  const rows = await sql`SELECT c.*, t.platform, t.external_id, t.name AS contact_name,
    t.username, t.phone, u.name AS assigned_name
    FROM conversations c JOIN contacts t ON t.id = c.contact_id
    LEFT JOIN app_users u ON u.id = c.assigned_to WHERE c.id = ${id} LIMIT 1`;
  return rows[0] ? conversation(rows[0]) : null;
}

export async function getMessages(conversationId: string): Promise<InboxMessage[]> {
  const rows = await db()`SELECT recent.*, u.name AS sent_by_name, files.attachments FROM (
      SELECT id, conversation_id, direction, kind, body, status, created_at, sent_by
      FROM messages WHERE conversation_id = ${conversationId}
      ORDER BY created_at DESC, id DESC LIMIT 500
    ) recent LEFT JOIN app_users u ON u.id = recent.sent_by
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', CASE WHEN a.expires_at > now() THEN coalesce(a.file_name, '') ELSE '' END,
        'type', CASE WHEN a.expires_at > now() THEN coalesce(a.mime_type, '') ELSE '' END,
        'state', CASE WHEN a.expires_at <= now() THEN 'expired'
          WHEN a.file_data IS NULL THEN 'unavailable' ELSE 'available' END
      ) ORDER BY a.position) AS attachments FROM chat_attachments a WHERE a.message_id = recent.id
    ) files ON true
    ORDER BY recent.created_at ASC, recent.id ASC`;
  return rows.map((row) => ({
    id: String(row.id), conversationId: String(row.conversation_id),
    direction: row.direction as InboxMessage["direction"],
    kind: row.kind as InboxMessage["kind"], body: String(row.body),
    status: row.status as InboxMessage["status"],
    sentByName: row.sent_by_name ? String(row.sent_by_name) : null,
    createdAt: iso(row.created_at),
    attachments: (row.attachments ?? []) as InboxMessage["attachments"],
  }));
}

export async function ingestMessage(input: {
  platform: "whatsapp" | "instagram";
  externalContactId: string;
  contactName: string;
  username?: string;
  phone?: string;
  externalMessageId: string;
  body: string;
  kind: "text" | "media" | "unsupported";
  timestamp: Date;
  attachments?: (ChatFile | null)[];
}) {
  const sql = db();
  const timestamp = input.timestamp.toISOString();
  const expiresAt = expiresAfterMessage(input.timestamp);
  const preview = input.body || (input.kind === "media" ? "Lampiran" : "");
  // A separate statement makes the new conversation visible to the message update in this transaction.
  await sql.transaction([
    sql`
    WITH contact AS (
      INSERT INTO contacts (platform, external_id, name, username, phone)
      VALUES (${input.platform}, ${input.externalContactId}, ${input.contactName},
        ${input.username ?? null}, ${input.phone ?? null})
      ON CONFLICT (platform, external_id) DO UPDATE SET
        name = CASE WHEN EXCLUDED.name = contacts.external_id
          OR (contacts.platform = 'instagram' AND EXCLUDED.name = 'Instagram ' || contacts.external_id)
          THEN contacts.name ELSE EXCLUDED.name END,
        username = COALESCE(EXCLUDED.username, contacts.username),
        phone = COALESCE(EXCLUDED.phone, contacts.phone)
      RETURNING id
    )
    INSERT INTO conversations (contact_id, last_message_at)
    SELECT id, ${timestamp}::timestamptz FROM contact
    ON CONFLICT (contact_id) DO NOTHING`,
    sql`WITH inserted AS (
      INSERT INTO messages (conversation_id, external_id, direction, kind, body, status, created_at)
      SELECT c.id, ${input.externalMessageId}, 'inbound', ${input.kind}, ${input.body},
        'sent', ${timestamp}::timestamptz
      FROM conversations c JOIN contacts t ON t.id = c.contact_id
      WHERE t.platform = ${input.platform} AND t.external_id = ${input.externalContactId}
      ON CONFLICT (external_id) DO NOTHING
      RETURNING conversation_id, id
    )
    UPDATE conversations c SET
      status = 'open', pending_since = NULL, unread_count = c.unread_count + 1,
      assigned_to = CASE WHEN c.reply_release_at <= clock_timestamp()
        AND (c.reply_send_until IS NULL OR c.reply_send_until <= clock_timestamp())
        THEN NULL ELSE c.assigned_to END,
      reply_release_at = NULL, last_inbound_message_id = inserted.id,
      last_inbound_at = GREATEST(c.last_inbound_at, ${timestamp}::timestamptz),
      last_message_at = GREATEST(c.last_message_at, ${timestamp}::timestamptz),
      last_message_preview = CASE WHEN ${timestamp}::timestamptz >= c.last_message_at THEN ${preview.slice(0, 160)} ELSE c.last_message_preview END,
      updated_at = now()
    FROM inserted WHERE c.id = inserted.conversation_id`,
    ...(input.attachments ?? []).map((file, position) => sql`
      INSERT INTO chat_attachments (message_id, position, file_name, mime_type, file_data, expires_at)
      SELECT m.id, ${position}, ${file?.name ?? null}, ${file?.type ?? null},
        CASE WHEN ${expiresAt}::timestamptz > now() THEN decode(${file?.data.toString("base64") ?? null}, 'base64') END,
        ${expiresAt}::timestamptz
      FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN contacts t ON t.id = c.contact_id
      WHERE m.external_id = ${input.externalMessageId} AND m.direction = 'inbound'
        AND t.platform = ${input.platform} AND t.external_id = ${input.externalContactId}
      ON CONFLICT (message_id, position) DO UPDATE
        SET file_data = excluded.file_data, file_name = excluded.file_name, mime_type = excluded.mime_type
        WHERE chat_attachments.file_data IS NULL AND chat_attachments.expires_at > now()
          AND excluded.file_data IS NOT NULL`),
  ]);
}
