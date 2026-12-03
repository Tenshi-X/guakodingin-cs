import { NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth";
import { noteIdPattern, stageNotePart } from "@/lib/team-notes";
import { MAX_NOTE_FILE_BYTES, NOTE_FILE_PART_BYTES } from "@/lib/team-note-types";

export async function PUT(request: Request) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Masuk terlebih dahulu." }, { status: 401 });
  if (!sameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const query = new URL(request.url).searchParams;
  const uploadId = query.get("uploadId") ?? "";
  const index = query.get("part") ?? "";
  if (!noteIdPattern.test(uploadId) || !/^\d$/.test(index) || Number(index) >= Math.ceil(MAX_NOTE_FILE_BYTES / NOTE_FILE_PART_BYTES)) {
    return NextResponse.json({ error: "Bagian lampiran tidak valid." }, { status: 400 });
  }
  const part = Number(index);
  const maxBytes = Math.min(NOTE_FILE_PART_BYTES, MAX_NOTE_FILE_BYTES - part * NOTE_FILE_PART_BYTES);
  if (Number(request.headers.get("content-length")) > maxBytes) {
    return NextResponse.json({ error: "Bagian lampiran terlalu besar." }, { status: 413 });
  }
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > maxBytes) return NextResponse.json({ error: "Ukuran bagian lampiran tidak valid." }, { status: 413 });
  await stageNotePart(user.id, uploadId, part, bytes);
  return NextResponse.json({ ok: true });
}
