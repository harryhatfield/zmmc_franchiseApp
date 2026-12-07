/** The Library: ZMMC's documents for every farm (operations manual, HACCP, rearing policy). */

export const LIBRARY_CATEGORIES = ["operations_manual", "haccp", "rearing_policy", "other"] as const;
export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];

export const LIBRARY_CATEGORY_LABELS: Record<LibraryCategory, string> = {
  operations_manual: "Operations manual",
  haccp: "HACCP",
  rearing_policy: "Rearing policy",
  other: "Other",
};

/** Largest file ZMMC can upload. Server actions and the proxy allow a little more (next.config.ts). */
export const LIBRARY_MAX_BYTES = 20 * 1024 * 1024;

/** File types the Library accepts, by extension, with the content type they are served as. */
export const LIBRARY_FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

export const LIBRARY_ACCEPT = Object.keys(LIBRARY_FILE_TYPES)
  .map((e) => `.${e}`)
  .join(",");

/** Check an uploaded file's name and size. Returns the content type to store, or an error for the form. */
export function checkLibraryFile(name: string, size: number): { type: string } | { error: string } {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  const type = LIBRARY_FILE_TYPES[ext];
  if (!type) return { error: "Upload a PDF, Word, Excel or PowerPoint file, or a JPEG or PNG image." };
  if (size <= 0) return { error: "The file is empty." };
  if (size > LIBRARY_MAX_BYTES) return { error: "The file is larger than 20 MB." };
  return { type };
}

/** A file name safe for an object key and a Content-Disposition header. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[^a-zA-Z0-9._ -]/g, "_").replace(/\s+/g, " ").trim().slice(-120);
  return cleaned || "file";
}

/** Short type label for a stored file, such as "PDF" or "Word". */
export function fileKindLabel(fileName: string): string {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (ext === "pdf") return "PDF";
  if (ext === "doc" || ext === "docx") return "Word";
  if (ext === "xls" || ext === "xlsx") return "Excel";
  if (ext === "ppt" || ext === "pptx") return "PowerPoint";
  if (ext === "jpg" || ext === "jpeg" || ext === "png") return "Image";
  return ext.toUpperCase() || "File";
}

/** 1536 -> "1.5 KB", 2_400_000 -> "2.3 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
