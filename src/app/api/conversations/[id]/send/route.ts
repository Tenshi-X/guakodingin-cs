import { NextRequest, NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth";
import { db } from "@/lib/db";
import { getConversation } from "@/lib/inbox";
import { sendMetaText } from "@/lib/meta";
import { REPLY_RELEASE_SECONDS } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Masuk terlebih dahulu" }, { status: 401 });
  if (!sameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid" }, { status: 403 });
  const { id } = await params;
  if (!uuid.test(id)) return NextResponse.json({ error: "ID tidak valid" }, { status: 400 });
  const payload = await request.json().catch(() => ({}));
  const body = typeof payload.body === "string" ? payload.body.trim() : "";
  if (!body || body.length > 1000) return NextResponse.json({ error: "Pesan harus berisi 1–1.000 karakter" }, { status: 400 });
  const conversation = await getConversation(id);
  if (!conversation) return NextResponse.json({ error: "Percakapan tidak ditemukan" }, { status: 404 });
  if (conversation.assignedTo !== user.id) {
    return NextResponse.json({ error: conversation.assignedTo
      ? "Percakapan sedang ditangani anggota lain"
      : "Klik Ambil percakapan sebelum mengirim balasan" }, { status: 409 });
  }
  if (conversation.platform === "whatsapp" &&
      (!conversation.lastInboundAt || Date.now() - new Date(conversation.lastInboundAt).getTime() >= 24 * 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Jendela balasan WhatsApp 24 jam telah berakhir. Gunakan template yang disetujui di Meta." }, { status: 409 });
  }
  const sql = db();
  // Keep the assignment stable while Meta handles the send, with a lease if the request stops unexpectedly.
  const [pending] = await sql`WITH reserved AS (
    UPDATE conversations SET reply_send_until = clock_timestamp() + interval '30 seconds'
    WHERE id = ${id} AND assigned_to = ${user.id}
      AND (reply_release_at IS NULL OR reply_release_at > clock_timestamp())
      AND (reply_send_until IS NULL OR reply_send_until <= clock_timestamp())
    RETURNING id, reply_send_until::text AS send_lease, last_inbound_message_id
  ), queued AS (
    INSERT INTO messages (conversation_id, direction, kind, body, status, sent_by)
    SELECT id, 'outbound', 'text', ${body}, 'pending', ${user.id} FROM reserved RETURNING id, created_at::text AS created_at
  )
  SELECT queued.*, reserved.send_lease, reserved.last_inbound_message_id FROM queued CROSS JOIN reserved`;
  if (!pending) return NextResponse.json({ error: "Penugasan berubah atau balasan masih dikirim. Periksa percakapan sebelum mencoba lagi." }, { status: 409 });

  let externalId: string | undefined;
  try {
    externalId = await sendMetaText(conversation.platform, conversation.externalId, body);
  } catch (error) {
    await sql.transaction([
      sql`UPDATE conversations SET reply_send_until = NULL
        WHERE id = ${id} AND reply_send_until = ${pending.send_lease}::timestamptz`,
      sql`UPDATE messages SET status = 'failed' WHERE id = ${pending.id}`,
    ]);
    const detail = error instanceof Error ? error.message : "Gagal mengirim pesan";
    return NextResponse.json({ error: detail }, { status: 502 });
  }

  await sql.transaction([
    sql`UPDATE conversations SET status = 'open', reply_send_until = NULL,
      reply_release_at = CASE WHEN last_inbound_message_id IS NOT DISTINCT FROM ${pending.last_inbound_message_id}::uuid
        THEN clock_timestamp() + ${REPLY_RELEASE_SECONDS} * interval '1 second' ELSE NULL END,
      last_message_at = GREATEST(last_message_at, ${pending.created_at}::timestamptz),
      last_message_preview = CASE WHEN last_message_at <= ${pending.created_at}::timestamptz
        THEN ${body.slice(0, 160)} ELSE last_message_preview END,
      updated_at = now()
      WHERE id = ${id} AND assigned_to = ${user.id}
        AND reply_send_until = ${pending.send_lease}::timestamptz AND reply_send_until > clock_timestamp()`,
    sql`UPDATE messages SET status = 'sent', external_id = ${externalId ?? null} WHERE id = ${pending.id}`,
  ]);
  return NextResponse.json({ ok: true });
}
