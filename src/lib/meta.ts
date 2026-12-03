import { createHmac, timingSafeEqual } from "node:crypto";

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
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload), cache: "no-store", signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const error = result.error as { message?: string } | undefined;
    throw new Error(error?.message || `Meta mengembalikan HTTP ${response.status}`);
  }
  const waMessages = result.messages as { id?: string }[] | undefined;
  return isWa ? waMessages?.[0]?.id : result.message_id as string | undefined;
}
