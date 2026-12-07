import { z } from "zod";
import { getDb } from "@/db/client";
import { getUploads } from "@/lib/storage";
import { getLibraryDocument } from "@/server/data";
import { ForbiddenError, NotFoundError } from "@/server/data/errors";
import { requireUser } from "@/server/session";

/** Opened in the browser; everything else downloads. */
const INLINE = new Set(["application/pdf", "image/jpeg", "image/png"]);

/**
 * A Library document's file, streamed through the app so the bucket stays private.
 * Anyone signed in can read the Library; a removed document's file is for ZMMC only.
 */
export async function GET(request: Request, { params }: { params: Promise<{ docId: string }> }) {
  const user = await requireUser();
  const docId = z.uuid().safeParse((await params).docId);
  if (!docId.success) return new Response("Not found.", { status: 404 });
  try {
    const doc = await getLibraryDocument(getDb(), user, docId.data);
    if (!doc.fileKey || !doc.fileName || !doc.fileType) return new Response("This document has no file yet.", { status: 404 });
    const file = await getUploads().download(doc.fileKey);
    const download = new URL(request.url).searchParams.has("download") || !INLINE.has(doc.fileType);
    const name = doc.fileName.replace(/"/g, "");
    return new Response(file.stream(), {
      headers: {
        "Content-Type": doc.fileType,
        ...(doc.fileSizeBytes ? { "Content-Length": String(doc.fileSizeBytes) } : {}),
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return new Response(error.message, { status: error.status });
    console.error("Library file download failed", error);
    return new Response("The file could not be opened. Please try again.", { status: 502 });
  }
}
