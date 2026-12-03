import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { isPreviewImage } from "@/lib/chat-attachment-types";

type Params = { params: Promise<{ id: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, { params }: Params) {
  if (!await getSession()) return new NextResponse(null, { status: 401 });
  const { id } = await params;
  if (!uuid.test(id)) return new NextResponse(null, { status: 404 });
  const [file] = await db()`SELECT file_name, mime_type, encode(file_data, 'base64') AS data
    FROM chat_attachments WHERE id = ${id} AND file_data IS NOT NULL AND expires_at > now()`;
  if (!file) return new NextResponse(null, { status: 404 });
  const preview = request.nextUrl.searchParams.get("preview") === "1" && isPreviewImage(file.mime_type);
  const name = Buffer.from(String(file.file_name), "utf8").toString("utf8");
  const encodedName = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  return new NextResponse(new Uint8Array(Buffer.from(file.data, "base64")), { headers: {
    "Content-Type": preview ? file.mime_type : "application/octet-stream",
    "Content-Disposition": `${preview ? "inline" : "attachment"}; filename*=UTF-8''${encodedName}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  } });
}
