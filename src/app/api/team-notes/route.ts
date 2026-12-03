import { NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth";
import { createTeamNote, listTeamNotes, readNoteForm } from "@/lib/team-notes";

export async function GET() {
  if (!await getSession()) return NextResponse.json({ error: "Masuk terlebih dahulu." }, { status: 401 });
  return NextResponse.json({ notes: await listTeamNotes() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Masuk terlebih dahulu." }, { status: 401 });
  if (!sameOrigin(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const form = await readNoteForm(request);
  if (form.error) return NextResponse.json({ error: form.error }, { status: form.status });
  if (!await createTeamNote(form.input, user.id)) return NextResponse.json({ error: "Lampiran belum lengkap. Coba simpan kembali." }, { status: 409 });
  return NextResponse.json({ ok: true }, { status: 201 });
}
