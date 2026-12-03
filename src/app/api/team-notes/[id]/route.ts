import { NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth";
import { deleteTeamNote, getTeamNoteFile, noteIdPattern, noteRevision, readNoteForm, updateTeamNote } from "@/lib/team-notes";

type Params = { params: Promise<{ id: string }> };
const unauthorized = () => NextResponse.json({ error: "Masuk terlebih dahulu." }, { status: 401 });
const invalid = () => NextResponse.json({ error: "Permintaan tidak valid." }, { status: 400 });
const conflict = () => NextResponse.json({ error: "Catatan sudah diubah atau dihapus. Buka kembali catatan terbaru." }, { status: 409 });

export async function GET(_request: Request, { params }: Params) {
  if (!await getSession()) return unauthorized();
  const { id } = await params;
  if (!noteIdPattern.test(id)) return invalid();
  const file = await getTeamNoteFile(id);
  if (!file) return NextResponse.json({ error: "Lampiran tidak ditemukan." }, { status: 404 });
  const name = encodeURIComponent(file.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  const bytes = Buffer.from(file.data, "base64");
  let offset = 0;
  const stream = new ReadableStream<Uint8Array>({ pull(controller) {
    const end = Math.min(offset + 256 * 1024, bytes.length);
    if (end > offset) controller.enqueue(bytes.subarray(offset, end));
    offset = end;
    if (offset === bytes.length) controller.close();
  } });
  return new Response(stream, { headers: {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  } });
}

export async function PATCH(request: Request, { params }: Params) {
  const user = await getSession();
  if (!user) return unauthorized();
  if (!sameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const { id } = await params;
  if (!noteIdPattern.test(id)) return invalid();
  const form = await readNoteForm(request);
  if (form.error) return NextResponse.json({ error: form.error }, { status: form.status });
  if (!form.revision) return invalid();
  const result = await updateTeamNote(id, form.revision, form.input, user.id);
  if (result === "missing-file") return NextResponse.json({ error: "Lampiran belum lengkap. Coba simpan kembali." }, { status: 409 });
  if (result === "conflict") return conflict();
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, { params }: Params) {
  if (!await getSession()) return unauthorized();
  if (!sameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const { id } = await params;
  const revision = noteRevision(new URL(request.url).searchParams.get("revision"));
  if (!noteIdPattern.test(id) || !revision) return invalid();
  if (!await deleteTeamNote(id, revision)) return conflict();
  return NextResponse.json({ ok: true });
}
