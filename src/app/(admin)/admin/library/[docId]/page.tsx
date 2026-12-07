import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/forms";
import { LibraryDetailsFields, LibraryFileField } from "@/components/library/LibraryFields";
import { FileButtons, FileSummary } from "@/components/library/LibraryParts";
import { cardClass, linkClass, secondaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { formatDate } from "@/lib/format";
import { LIBRARY_CATEGORY_LABELS } from "@/lib/library";
import { getLibraryDocument } from "@/server/data";
import { NotFoundError } from "@/server/data/errors";
import { requireZmmcUser } from "@/server/session";
import { removeLibraryDocumentAction, restoreLibraryDocumentAction, updateLibraryDocumentAction, uploadLibraryFileAction } from "../actions";

export const metadata: Metadata = { title: "Library document" };

const DONE = {
  created: "Document added.",
  upload_failed: "Document added, but the file could not be saved. Upload it again below.",
  uploaded: "File uploaded. Farms can open it now.",
  removed: "Document removed. Farms no longer see it.",
  restored: "Document put back in the Library.",
} as const;

export default async function AdminLibraryDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ docId: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const user = await requireZmmcUser();
  const id = z.uuid().safeParse((await params).docId);
  if (!id.success) notFound();
  const doc = await getLibraryDocument(getDb(), user, id.data).catch((error) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const q = await searchParams;
  const notice = q.done && q.done in DONE ? DONE[q.done as keyof typeof DONE] : null;
  const failed = q.done === "upload_failed";

  return (
    <div className="space-y-6">
      <Link href="/admin/library" className={linkClass}>
        Library
      </Link>
      <div>
        <p className="text-sm font-medium text-muted">{LIBRARY_CATEGORY_LABELS[doc.category]}</p>
        <h1 className="font-serif text-3xl font-semibold text-teal">{doc.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <FileSummary doc={doc} />
          {doc.removedAt ? (
            <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-900">Removed {formatDate(doc.removedAt)}</span>
          ) : null}
        </div>
      </div>
      {notice ? (
        <p
          role={failed ? "alert" : "status"}
          className={
            failed
              ? "rounded-md border border-red-800/30 bg-red-50 px-3 py-2 text-red-900"
              : "rounded-md border border-teal/30 bg-cream-50 px-3 py-2"
          }
        >
          {notice}
        </p>
      ) : null}

      <section aria-labelledby="file" className={`${cardClass} space-y-4`}>
        <h2 id="file" className="font-serif text-2xl font-semibold text-teal">
          File
        </h2>
        <FileButtons doc={doc} />
        <ActionForm action={uploadLibraryFileAction} submitLabel={doc.fileKey ? "Replace file" : "Upload file"} pendingLabel="Uploading" submitClassName={secondaryButtonClass}>
          <input type="hidden" name="id" value={doc.id} />
          <LibraryFileField label={doc.fileKey ? "New file" : "File"} />
          {doc.fileKey ? <p className="text-sm text-muted">The file it replaces is kept by ZMMC, not shown to farms.</p> : null}
        </ActionForm>
      </section>

      <section aria-labelledby="details" className={`${cardClass} space-y-4`}>
        <h2 id="details" className="font-serif text-2xl font-semibold text-teal">
          Details
        </h2>
        <ActionForm action={updateLibraryDocumentAction} submitLabel="Save details" pendingLabel="Saving" submitClassName={secondaryButtonClass}>
          <input type="hidden" name="id" value={doc.id} />
          <LibraryDetailsFields title={doc.title} category={doc.category} body={doc.bodyMarkdown} />
        </ActionForm>
      </section>

      <section aria-labelledby="remove" className={`${cardClass} space-y-3`}>
        <h2 id="remove" className="font-serif text-2xl font-semibold text-teal">
          {doc.removedAt ? "Put back" : "Remove"}
        </h2>
        <p className="text-sm text-muted">
          {doc.removedAt
            ? "Farms will see this document again."
            : "Farms will no longer see this document. It is kept here and can be put back."}
        </p>
        <form action={doc.removedAt ? restoreLibraryDocumentAction : removeLibraryDocumentAction}>
          <input type="hidden" name="id" value={doc.id} />
          <button type="submit" className={secondaryButtonClass}>
            {doc.removedAt ? "Put back in the Library" : "Remove from the Library"}
          </button>
        </form>
      </section>
    </div>
  );
}
