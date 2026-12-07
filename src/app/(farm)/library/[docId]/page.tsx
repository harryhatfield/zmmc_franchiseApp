import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DocBody, FileButtons, FileSummary } from "@/components/library/LibraryParts";
import { linkClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { LIBRARY_CATEGORY_LABELS } from "@/lib/library";
import { getLibraryDocument } from "@/server/data";
import { NotFoundError } from "@/server/data/errors";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Library" };

export default async function LibraryDocumentPage({ params }: { params: Promise<{ docId: string }> }) {
  const user = await requireFarmUser();
  const id = z.uuid().safeParse((await params).docId);
  if (!id.success) notFound();
  const doc = await getLibraryDocument(getDb(), user, id.data).catch((error) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  return (
    <div className="space-y-6">
      <Link href="/library" className={linkClass}>
        Library
      </Link>
      <div>
        <p className="text-sm font-medium text-muted">{LIBRARY_CATEGORY_LABELS[doc.category]}</p>
        <h1 className="font-serif text-3xl font-semibold text-teal">{doc.title}</h1>
        <div className="mt-2">
          <FileSummary doc={doc} />
        </div>
      </div>
      <DocBody doc={doc} />
      <FileButtons doc={doc} />
    </div>
  );
}
