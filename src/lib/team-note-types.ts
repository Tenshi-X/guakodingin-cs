export const MAX_NOTE_FILE_MB = 10;
export const MAX_NOTE_FILE_BYTES = MAX_NOTE_FILE_MB * 1024 * 1024;
export const NOTE_FILE_PART_BYTES = 3 * 1024 * 1024;
export const MAX_NOTE_BODY = 12000;
export const MAX_NOTE_TITLE = 120;

export type TeamNote = {
  id: string;
  title: string;
  body: string;
  fileName: string | null;
  revision: number;
  updatedBy: string | null;
  updatedAt: string;
};
