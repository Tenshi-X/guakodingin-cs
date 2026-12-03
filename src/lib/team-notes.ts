import { db } from "./db";
import { MAX_NOTE_BODY, MAX_NOTE_FILE_BYTES, MAX_NOTE_TITLE, type TeamNote } from "./team-note-types";

export const noteIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function noteRevision(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) return null;
  const revision = Number(value);
  return revision > 0 && revision < 2147483647 ? revision : null;
}

export async function readNoteForm(request: Request) {
  const cap = MAX_NOTE_FILE_BYTES + 128 * 1024;
  if (Number(request.headers.get("content-length")) > cap) return { error: "Ukuran lampiran maksimal 3 MB.", status: 413 } as const;
  const form = await request.formData().catch(() => null);
  if (!form) return { error: "Form catatan tidak valid.", status: 400 } as const;

  const kind = form.get("kind");
  const title = form.get("title");
  const rawBody = form.get("body");
  const body = typeof rawBody === "string" ? rawBody.replace(/\r\n?/g, "\n") : null;
  if ((kind !== "template" && kind !== "note") || typeof title !== "string" || body === null
    || !title.trim() || title.trim().length > MAX_NOTE_TITLE || body.length > MAX_NOTE_BODY) {
    return { error: "Isi judul dan periksa panjang catatan.", status: 400 } as const;
  }
  if (kind === "template" && !body.trim()) return { error: "Isi teks template chat.", status: 400 } as const;

  const file = form.get("file");
  const upload = file instanceof File && file.name ? file : null;
  if (upload && upload.size > MAX_NOTE_FILE_BYTES) return { error: "Ukuran lampiran maksimal 3 MB.", status: 413 } as const;
  const attachment = upload ? {
    name: Array.from(upload.name.replace(/[\p{Cc}\p{Cf}/\\]/gu, "_")).slice(0, 160).join("") || "lampiran",
    data: Buffer.from(await upload.arrayBuffer()).toString("base64"),
  } : null;
  return { input: { kind, title: title.trim(), body: body.trim(), attachment, removeFile: form.get("removeFile") === "true" },
    revision: noteRevision(form.get("revision")) } as const;
}

type NoteInput = NonNullable<Awaited<ReturnType<typeof readNoteForm>>["input"]>;

export async function listTeamNotes(): Promise<TeamNote[]> {
  return await db()`SELECT n.id, n.kind, n.title, n.body, n.file_name AS "fileName", n.revision,
    u.name AS "updatedBy", n.updated_at AS "updatedAt"
    FROM team_notes n LEFT JOIN app_users u ON u.id = n.updated_by
    ORDER BY n.updated_at DESC, n.id` as TeamNote[];
}

export async function createTeamNote(input: NoteInput, userId: string) {
  await db()`INSERT INTO team_notes (kind, title, body, file_name, file_data, updated_by)
    VALUES (${input.kind}, ${input.title}, ${input.body}, ${input.attachment?.name ?? null},
      decode(${input.attachment?.data ?? null}, 'base64'), ${userId})`;
}

export async function updateTeamNote(id: string, revision: number, input: NoteInput, userId: string) {
  const replaceFile = input.attachment !== null || input.removeFile;
  const rows = await db()`UPDATE team_notes SET kind = ${input.kind}, title = ${input.title}, body = ${input.body},
    file_name = CASE WHEN ${replaceFile} THEN ${input.attachment?.name ?? null} ELSE file_name END,
    file_data = CASE WHEN ${replaceFile} THEN decode(${input.attachment?.data ?? null}, 'base64') ELSE file_data END,
    updated_by = ${userId}, updated_at = now(), revision = revision + 1
    WHERE id = ${id} AND revision = ${revision} RETURNING id`;
  return rows.length > 0;
}

export async function deleteTeamNote(id: string, revision: number) {
  const rows = await db()`DELETE FROM team_notes WHERE id = ${id} AND revision = ${revision} RETURNING id`;
  return rows.length > 0;
}

export async function getTeamNoteFile(id: string) {
  const [file] = await db()`SELECT file_name AS name, encode(file_data, 'base64') AS data
    FROM team_notes WHERE id = ${id} AND file_data IS NOT NULL`;
  return file as { name: string; data: string } | undefined;
}
