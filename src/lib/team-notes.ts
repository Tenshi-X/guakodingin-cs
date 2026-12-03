import { db } from "./db";
import { MAX_NOTE_BODY, MAX_NOTE_FILE_BYTES, MAX_NOTE_FILE_MB, MAX_NOTE_TITLE, NOTE_FILE_PART_BYTES, type TeamNote } from "./team-note-types";

export const noteIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function noteRevision(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) return null;
  const revision = Number(value);
  return revision > 0 && revision < 2147483647 ? revision : null;
}

export async function readNoteForm(request: Request) {
  const cap = NOTE_FILE_PART_BYTES + 128 * 1024;
  if (Number(request.headers.get("content-length")) > cap) return { error: "Unggah lampiran dari Catatan Tim.", status: 413 } as const;
  const form = await request.formData().catch(() => null);
  if (!form) return { error: "Form catatan tidak valid.", status: 400 } as const;

  const title = form.get("title");
  const rawBody = form.get("body");
  const body = typeof rawBody === "string" ? rawBody.replace(/\r\n?/g, "\n") : null;
  if (typeof title !== "string" || !title.trim() || title.trim().length > MAX_NOTE_TITLE
    || body === null || !body.trim() || body.length > MAX_NOTE_BODY) {
    return { error: "Isi judul dan teks catatan sesuai batas karakter.", status: 400 } as const;
  }

  const file = form.get("file");
  const upload = file instanceof File && file.name ? file : null;
  if (upload && upload.size > NOTE_FILE_PART_BYTES) return { error: "Unggah lampiran dari Catatan Tim.", status: 413 } as const;
  const uploadId = form.get("uploadId");
  const uploadName = form.get("uploadName");
  const uploadSize = Number(form.get("uploadSize"));
  if (uploadId !== null && (typeof uploadId !== "string" || !noteIdPattern.test(uploadId)
    || typeof uploadName !== "string" || !uploadName.trim() || !Number.isInteger(uploadSize) || uploadSize <= 0 || uploadSize > MAX_NOTE_FILE_BYTES)) {
    return { error: `Lampiran tidak valid. Ukuran maksimal ${MAX_NOTE_FILE_MB} MB.`, status: 400 } as const;
  }
  const attachment = typeof uploadId === "string" && typeof uploadName === "string" ? {
    name: cleanFileName(uploadName), uploadId, size: uploadSize, data: null,
  } : upload ? {
    name: cleanFileName(upload.name), uploadId: null, size: upload.size,
    data: Buffer.from(await upload.arrayBuffer()).toString("base64"),
  } : null;
  return { input: { title: title.trim(), body: body.trim(), attachment, removeFile: form.get("removeFile") === "true" },
    revision: noteRevision(form.get("revision")) } as const;
}

type NoteInput = NonNullable<Awaited<ReturnType<typeof readNoteForm>>["input"]>;

function cleanFileName(name: string) {
  return Array.from(name.toWellFormed().replace(/[\p{Cc}\p{Cf}/\\]/gu, "_")).slice(0, 160).join("") || "lampiran";
}

export async function stageNotePart(userId: string, uploadId: string, part: number, data: ArrayBuffer) {
  await db()`WITH expired AS (
    DELETE FROM team_note_upload_parts WHERE created_at < now() - interval '1 hour'
      AND (user_id, upload_id, part) <> (${userId}::uuid, ${uploadId}::uuid, ${part}::integer)
  )
  INSERT INTO team_note_upload_parts (user_id, upload_id, part, data)
  VALUES (${userId}, ${uploadId}, ${part}, decode(${Buffer.from(data).toString("base64")}, 'base64'))
  ON CONFLICT (user_id, upload_id, part) DO UPDATE SET data = EXCLUDED.data, created_at = now()`;
}

function attachmentBytes(sql: ReturnType<typeof db>, attachment: NoteInput["attachment"], userId: string) {
  if (!attachment?.uploadId) return sql`decode(${attachment?.data ?? null}, 'base64')`;
  const count = Math.ceil(attachment.size / NOTE_FILE_PART_BYTES);
  return sql`(SELECT string_agg(data, ''::bytea ORDER BY part) FROM team_note_upload_parts
    WHERE user_id = ${userId} AND upload_id = ${attachment.uploadId} AND created_at >= now() - interval '1 hour'
    HAVING count(*) = ${count} AND bool_and(part < ${count}
      AND octet_length(data) = least(${NOTE_FILE_PART_BYTES}::integer, ${attachment.size}::integer - part * ${NOTE_FILE_PART_BYTES}::integer)))`;
}

export async function listTeamNotes(): Promise<TeamNote[]> {
  return await db()`SELECT n.id, n.title, n.body, n.file_name AS "fileName", n.revision,
    u.name AS "updatedBy", n.updated_at AS "updatedAt"
    FROM team_notes n LEFT JOIN app_users u ON u.id = n.updated_by
    ORDER BY n.updated_at DESC, n.id` as TeamNote[];
}

export async function createTeamNote(input: NoteInput, userId: string) {
  const sql = db();
  const [result] = await sql`WITH file AS (SELECT ${attachmentBytes(sql, input.attachment, userId)} AS data), saved AS (
    INSERT INTO team_notes (title, body, file_name, file_data, updated_by)
    SELECT ${input.title}, ${input.body}, ${input.attachment?.name ?? null}, data, ${userId} FROM file
    WHERE ${input.attachment?.name ?? null}::text IS NULL OR data IS NOT NULL RETURNING id
  ), consumed AS (
    DELETE FROM team_note_upload_parts WHERE user_id = ${userId} AND upload_id = ${input.attachment?.uploadId ?? null}
    AND EXISTS (SELECT FROM saved)
  ) SELECT EXISTS (SELECT FROM saved) AS saved`;
  return result.saved as boolean;
}

export async function updateTeamNote(id: string, revision: number, input: NoteInput, userId: string) {
  const replaceFile = input.attachment !== null || input.removeFile;
  const sql = db();
  const [result] = await sql`WITH file AS (SELECT ${attachmentBytes(sql, input.attachment, userId)} AS data), saved AS (
    UPDATE team_notes SET title = ${input.title}, body = ${input.body},
    file_name = CASE WHEN ${replaceFile} THEN ${input.attachment?.name ?? null} ELSE file_name END,
    file_data = CASE WHEN ${replaceFile} THEN file.data ELSE file_data END,
    updated_by = ${userId}, updated_at = now(), revision = revision + 1
    FROM file WHERE id = ${id} AND revision = ${revision}
      AND (${input.attachment?.name ?? null}::text IS NULL OR file.data IS NOT NULL) RETURNING id
  ), consumed AS (
    DELETE FROM team_note_upload_parts WHERE user_id = ${userId} AND upload_id = ${input.attachment?.uploadId ?? null}
    AND EXISTS (SELECT FROM saved)
  ) SELECT EXISTS (SELECT FROM saved) AS saved, EXISTS (SELECT FROM file WHERE data IS NOT NULL) AS has_file`;
  return result.saved ? "saved" : input.attachment && !result.has_file ? "missing-file" : "conflict";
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
