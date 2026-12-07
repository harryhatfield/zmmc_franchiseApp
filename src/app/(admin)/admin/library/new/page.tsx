import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/forms";
import { LibraryDetailsFields, LibraryFileField } from "@/components/library/LibraryFields";
import { cardClass, linkClass } from "@/components/ui";
import { requireZmmcUser } from "@/server/session";
import { createLibraryDocumentAction } from "../actions";

export const metadata: Metadata = { title: "Add document" };

export default async function NewLibraryDocumentPage() {
  await requireZmmcUser();
  return (
    <div className="space-y-6">
      <Link href="/admin/library" className={linkClass}>
        Library
      </Link>
      <h1 className="font-serif text-3xl font-semibold text-teal">Add document</h1>
      <div className={cardClass}>
        <ActionForm action={createLibraryDocumentAction} submitLabel="Add document" pendingLabel="Adding">
          <LibraryDetailsFields />
          <LibraryFileField optional />
          <p className="text-sm text-muted">Without a file, farms see the document as &quot;File to follow&quot;.</p>
        </ActionForm>
      </div>
    </div>
  );
}
