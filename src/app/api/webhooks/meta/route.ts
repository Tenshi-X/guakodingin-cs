import { after, NextRequest, NextResponse } from "next/server";
import { ingestMessage } from "@/lib/inbox";
import { fetchMetaAttachment, validMetaSignature } from "@/lib/meta";
import { db } from "@/lib/db";
import { refreshInstagramContactProfile } from "@/lib/instagram-contacts";
import { CHAT_ATTACHMENT_RETENTION_MS } from "@/lib/chat-attachment-types";
import type { Platform } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  if (query.get("hub.mode") === "subscribe" && process.env.META_VERIFY_TOKEN &&
      query.get("hub.verify_token") === process.env.META_VERIFY_TOKEN) {
    return new NextResponse(query.get("hub.challenge") || "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

type WhatsAppMedia = { id?: string; filename?: string; caption?: string };
type InstagramMedia = { type?: string; payload?: { url?: string; filename?: string; name?: string } };
const whatsAppMediaKinds = ["image", "document", "audio", "video", "sticker"] as const;
const instagramMediaKinds = new Set(["image", "video", "audio", "file", "sticker", "gif"]);

type MetaEvent = {
  object?: string;
  entry?: Array<{
    id?: string;
    messaging?: Array<{
      sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number;
      message?: { mid?: string; text?: string; is_echo?: boolean; attachments?: InstagramMedia[] };
    }>;
    changes?: Array<{ field?: string; value?: {
      metadata?: { phone_number_id?: string };
      contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
      messages?: Array<{ id?: string; from?: string; timestamp?: string; type?: string;
        text?: { body?: string } } & Partial<Record<typeof whatsAppMediaKinds[number], WhatsAppMedia>>>;
      statuses?: Array<{ id?: string; status?: string }>;
    } }>;
  }>;
};

function timestamp(value: number | string | undefined, multiplier = 1) {
  const date = new Date(Number(value) * multiplier);
  return Number.isFinite(date.getTime()) ? date : new Date();
}

async function receiveMedia(platform: Platform, createdAt: Date, reference?: string, name?: string) {
  if (typeof reference !== "string" || Date.now() - createdAt.getTime() >= CHAT_ATTACHMENT_RETENTION_MS) return null;
  try {
    return await fetchMetaAttachment(platform, reference, typeof name === "string" ? name : undefined);
  } catch {
    console.warn("Chat attachment download failed", { platform });
    return null;
  }
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!validMetaSignature(raw, request.headers.get("x-hub-signature-256")))
    return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  let event: MetaEvent;
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!Array.isArray(event.entry)) return NextResponse.json({ ok: true });

  const instagramContacts = new Set<string>();
  for (const entry of event.entry) {
    if (event.object === "whatsapp_business_account") {
      for (const change of entry.changes || []) {
        if (change.field !== "messages" || !change.value) continue;
        if (change.value.metadata?.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID) continue;
        for (const status of change.value.statuses || []) {
          if (status.id && ["sent", "delivered", "read", "failed"].includes(status.status || ""))
            await db()`UPDATE messages SET status = ${status.status} WHERE external_id = ${status.id}`;
        }
        for (const message of change.value.messages || []) {
          if (!message.id || !message.from) continue;
          const contact = change.value.contacts?.find((item) => item.wa_id === message.from);
          const mediaKind = whatsAppMediaKinds.find((type) => type === message.type);
          const media = mediaKind ? message[mediaKind] : undefined;
          const kind = message.type === "text" ? "text" : mediaKind ? "media" : "unsupported";
          const body = kind === "text" ? message.text?.body || "[Pesan teks kosong]" : kind === "media" ? media?.caption ?? "" : `[Pesan ${message.type || "lainnya"} belum didukung]`;
          const createdAt = timestamp(message.timestamp, 1000);
          await ingestMessage({ platform: "whatsapp", externalContactId: message.from,
            contactName: contact?.profile?.name || message.from, phone: message.from,
            externalMessageId: message.id, body, kind, timestamp: createdAt,
            attachments: mediaKind ? [await receiveMedia("whatsapp", createdAt, media?.id, media?.filename)] : undefined });
        }
      }
    } else if (event.object === "instagram") {
      if (entry.id !== process.env.INSTAGRAM_ACCOUNT_ID) continue;
      for (const item of entry.messaging || []) {
        const message = item.message;
        if (!message?.mid || !item.sender?.id || message.is_echo || item.sender.id === process.env.INSTAGRAM_ACCOUNT_ID) continue;
        const media = Array.isArray(message.attachments) ? message.attachments.slice(0, 10) : [];
        const kind = media.length ? "media" : message.text ? "text" : "unsupported";
        const body = message.text || (kind === "media" ? "" : "[Pesan belum didukung]");
        const createdAt = timestamp(item.timestamp);
        const attachments = await Promise.all(media.map((file) => instagramMediaKinds.has(file?.type ?? "")
          ? receiveMedia("instagram", createdAt, file.payload?.url, file.payload?.filename ?? file.payload?.name)
          : null));
        await ingestMessage({ platform: "instagram", externalContactId: item.sender.id,
          contactName: `Instagram ${item.sender.id}`, externalMessageId: message.mid,
          body, kind, timestamp: createdAt, attachments });
        instagramContacts.add(item.sender.id);
      }
    }
  }
  if (instagramContacts.size) {
    after(async () => {
      for (const senderId of instagramContacts) await refreshInstagramContactProfile(senderId);
    });
  }
  return NextResponse.json({ ok: true });
}
