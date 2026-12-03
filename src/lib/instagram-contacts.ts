import { db } from "./db";
import { getInstagramProfile } from "./meta";

// Limit retries for unavailable profiles while keeping names stored in Postgres.
const attempts = new Map<string, number>();
const retryAfter = 15 * 60 * 1000;

export async function refreshInstagramContactProfile(senderId: string) {
  if (!/^\d+$/.test(senderId)) return;
  const key = `${process.env.INSTAGRAM_ACCOUNT_ID || ""}:${senderId}`;
  const now = Date.now();
  if ((attempts.get(key) || 0) > now) return;
  attempts.delete(key);
  if (attempts.size >= 1000) attempts.delete(attempts.keys().next().value!);
  attempts.set(key, now + retryAfter);

  try {
    const sql = db();
    const contacts = await sql`SELECT name, username FROM contacts
      WHERE platform = 'instagram' AND external_id = ${senderId} LIMIT 1`;
    const contact = contacts[0];
    if (!contact || contact.username) return;
    const profile = await getInstagramProfile(senderId);
    if (!profile) return;
    const name = profile.name || profile.username || String(contact.name);
    await sql`UPDATE contacts SET name = ${name}, username = COALESCE(${profile.username}, username)
      WHERE platform = 'instagram' AND external_id = ${senderId}`;
  } catch {
    // Profile enrichment must never prevent receiving or opening a conversation.
    console.warn("Instagram contact profile could not be updated");
  }
}
