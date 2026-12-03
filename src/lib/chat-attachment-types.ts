import type { Platform } from "./types";

export const MAX_CHAT_FILE_BYTES = 4 * 1024 * 1024;
export const CHAT_ATTACHMENT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const mediaTypes = {
  image: { "image/jpeg": ".jpg,.jpeg", "image/png": ".png", "image/gif": ".gif" },
  video: { "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "video/x-msvideo": ".avi", "video/ogg": ".ogv", "video/3gpp": ".3gp" },
  audio: { "audio/aac": ".aac", "audio/mp4": ".m4a", "audio/wav": ".wav", "audio/mpeg": ".mp3", "audio/amr": ".amr", "audio/ogg": ".ogg,.opus" },
  document: {
    "application/pdf": ".pdf", "text/plain": ".txt",
    "application/msword": ".doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.ms-excel": ".xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
    "application/vnd.ms-powerpoint": ".ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  },
} as const;

export type ChatMediaKind = keyof typeof mediaTypes;
export type ChatAttachment = { id: string; name: string; type: string; state: "available" | "unavailable" | "expired" };

const excludedTypes: Record<Platform, string[]> = {
  instagram: [".3gp", ".mp3", ".amr", ".ogg,.opus", ".txt", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"],
  whatsapp: [".gif", ".mov", ".webm", ".avi", ".ogv", ".wav"],
};

export function chatUploadFormat(platform: Platform, file: Pick<File, "name" | "type">) {
  const ext = `.${file.name.split(".").pop()?.toLowerCase()}`;
  for (const [kind, formats] of Object.entries(mediaTypes)) {
    for (const [type, extensions] of Object.entries(formats)) {
      if (excludedTypes[platform].includes(extensions)) continue;
      if (extensions.split(",").includes(ext) && (!file.type || file.type === type || file.type === "application/octet-stream" || (type === "audio/mp4" && file.type === "audio/x-m4a"))) {
        return { kind: kind as ChatMediaKind, type };
      }
    }
  }
  return null;
}

export function chatUploadAccept(platform: Platform) {
  return Object.values(mediaTypes).flatMap((formats) => Object.values(formats))
    .filter((extension) => !excludedTypes[platform].includes(extension)).join(",");
}

export function chatAttachmentNotice(platform: Platform) {
  return `silakan lihat lampiran di channel terkait (${platform === "instagram" ? "Instagram" : "WhatsApp"})`;
}

export function isPreviewImage(type: string) {
  return ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(type);
}
