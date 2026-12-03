import { createHmac, timingSafeEqual } from "node:crypto";
import type { ChatMediaKind } from "./chat-attachment-types";
import { downloadChatFile } from "./chat-attachments";
import type { Platform } from "./types";

const version = () => process.env.META_API_VERSION || "v25.0";

export type InstagramProfile = { name: string | null; username: string | null };

export async function getInstagramProfile(senderId: string): Promise<InstagramProfile | null> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (!token || !/^\d+$/.test(senderId)) return null;
  try {
    const response = await fetch(`https://graph.facebook.com/${version()}/${senderId}?fields=name,username`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000),
    });
    const result = await response.json().catch(() => null) as {
      name?: unknown; username?: unknown; error?: { code?: unknown };
    } | null;
    if (!response.ok || !result || result.error) {
      console.warn("Instagram profile lookup failed", {
        status: response.status,
        code: typeof result?.error?.code === "number" ? result.error.code : undefined,
      });
      return null;
    }
    const rawUsername = typeof result.username === "string" ? result.username.trim() : "";
    const username = /^[a-z\d._]{1,64}$/i.test(rawUsername) ? rawUsername : null;
    const name = typeof result.name === "string" ? result.name.trim().slice(0, 120) || null : null;
    return name || username ? { name, username } : null;
  } catch {
    console.warn("Instagram profile lookup could not complete");
    return null;
  }
}

export function validMetaSignature(body: string, signature: string | null) {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !signature?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  const received = signature.slice(7);
  if (!/^[a-f0-9]{64}$/i.test(received)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(received, "hex"));
}

export async function sendMetaText(platform: "whatsapp" | "instagram", recipient: string, text: string) {
  const isWa = platform === "whatsapp";
  const token = isWa ? process.env.WHATSAPP_ACCESS_TOKEN : process.env.INSTAGRAM_ACCESS_TOKEN;
  const account = isWa ? process.env.WHATSAPP_PHONE_NUMBER_ID : process.env.INSTAGRAM_ACCOUNT_ID;
  if (!token || !account) throw new Error(`Kredensial ${platform} belum diatur`);
  // Instagram Unified Login uses the Facebook Graph host and an explicit Instagram account ID.
  const endpoint = `https://graph.facebook.com/${version()}/${account}/messages`;
  const payload = isWa
    ? { messaging_product: "whatsapp", to: recipient, type: "text", text: { body: text, preview_url: false } }
    : { recipient: { id: recipient }, message: { text } };
  const result = await metaPost(endpoint, token, payload);
  return metaMessageId(result, platform);
}

async function metaPost(endpoint: string, token: string, payload: FormData | object, signal = AbortSignal.timeout(15000)) {
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  if (!(payload instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(endpoint, {
    method: "POST", headers, body: payload instanceof FormData ? payload : JSON.stringify(payload),
    cache: "no-store", redirect: "error", signal,
  });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const error = result.error as { message?: string } | undefined;
    throw new Error(error?.message || `Meta mengembalikan HTTP ${response.status}`);
  }
  return result;
}

function metaMessageId(result: Record<string, unknown>, platform: Platform) {
  const messages = result.messages as { id?: string }[] | undefined;
  return platform === "whatsapp" ? messages?.[0]?.id : result.message_id as string | undefined;
}

export async function sendMetaAttachment(platform: Platform, recipient: string, file: Blob, filename: string, kind: ChatMediaKind, caption: string) {
  const isWhatsApp = platform === "whatsapp";
  const token = isWhatsApp ? process.env.WHATSAPP_ACCESS_TOKEN : process.env.INSTAGRAM_ACCESS_TOKEN;
  const account = isWhatsApp ? process.env.WHATSAPP_PHONE_NUMBER_ID : process.env.INSTAGRAM_ACCOUNT_ID;
  if (!token || !account) throw new Error(`Kredensial ${platform} belum diatur`);
  const endpoint = `https://graph.facebook.com/${version()}/${account}`;
  const signal = AbortSignal.timeout(22000);
  const form = new FormData();
  if (isWhatsApp) {
    form.set("messaging_product", "whatsapp");
    form.set("type", file.type);
    form.set("file", file, filename);
    const uploaded = await metaPost(`${endpoint}/media`, token, form, signal);
    if (typeof uploaded.id !== "string") throw new Error("Meta tidak mengembalikan ID lampiran");
    const result = await metaPost(`${endpoint}/messages`, token, {
      messaging_product: "whatsapp", to: recipient, type: kind,
      [kind]: { id: uploaded.id, ...(caption ? { caption } : {}), ...(kind === "document" ? { filename } : {}) },
    }, signal);
    return metaMessageId(result, platform);
  }

  form.set("recipient", JSON.stringify({ id: recipient }));
  form.set("message", JSON.stringify({ attachment: { type: kind === "document" ? "file" : kind } }));
  form.set("filedata", file, filename.normalize("NFKD").replace(/[^\x20-\x7e]/g, "_").replace(/[";]/g, "_"));
  return metaMessageId(await metaPost(`${endpoint}/messages`, token, form, signal), platform);
}

export async function fetchMetaAttachment(platform: Platform, reference: string, name?: string) {
  const signal = AbortSignal.timeout(10000);
  let url = reference;
  const token = platform === "whatsapp" ? process.env.WHATSAPP_ACCESS_TOKEN : undefined;
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
  if (platform === "whatsapp") {
    if (!token || !/^\d+$/.test(reference)) return null;
    const metadata = new URL(`https://graph.facebook.com/${version()}/${reference}`);
    metadata.searchParams.set("phone_number_id", process.env.WHATSAPP_PHONE_NUMBER_ID ?? "");
    const response = await fetch(metadata, { headers, signal, redirect: "error", cache: "no-store" });
    if (!response.ok) return null;
    const info = await response.json() as { url?: string };
    if (typeof info.url !== "string") return null;
    url = info.url;
  }

  let target: URL;
  try { target = new URL(url); } catch { return null; }
  for (let redirects = 0; redirects <= 2; redirects++) {
    const host = target.hostname;
    const allowed = platform === "whatsapp"
      ? ["lookaside.fbsbx.com", "lookaside.facebook.com"].includes(host)
      : ["cdninstagram.com", "fbcdn.net", "fbsbx.com", "instagram.com"].some((domain) => host.endsWith(`.${domain}`));
    if (!allowed || target.protocol !== "https:" || target.port || target.username || target.password) return null;
    const response = await fetch(target, { headers, signal, redirect: "manual", cache: "no-store" });
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) return downloadChatFile(response, name);
    await response.body?.cancel();
    target = new URL(location, target);
  }
  return null;
}
