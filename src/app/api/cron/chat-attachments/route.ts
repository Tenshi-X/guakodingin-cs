import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { purgeExpiredChatAttachments } from "@/lib/chat-attachments";
import { syncConversationStatuses } from "@/lib/inbox";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Cron belum dikonfigurasi" }, { status: 503 });
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return new NextResponse(null, { status: 401 });
  }
  const [removed, closedConversations] = await Promise.all([purgeExpiredChatAttachments(), syncConversationStatuses()]);
  return NextResponse.json({ removed, closedConversations });
}
