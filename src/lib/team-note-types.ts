export const MAX_NOTE_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_NOTE_BODY = 12000;
export const MAX_NOTE_TITLE = 120;

export type NoteKind = "template" | "note";
export type TeamNote = {
  id: string;
  kind: NoteKind;
  title: string;
  body: string;
  fileName: string | null;
  revision: number;
  updatedBy: string | null;
  updatedAt: string;
};
