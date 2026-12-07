import type { Metadata } from "next";
import Link from "next/link";
import { LibraryList } from "@/components/library/LibraryParts";
import { primaryButtonClass } from "@/components/ui";
import { getDb } from "@/db/client";
import { listLibrary } from "@/server/data";
import { requireZmmcUser } from "@/server/session";

export const metadata: Metadata = { title: "Library" };

export default async function AdminLibraryPage() {
  const user = await requireZmmcUser();
  const rows = await listLibrary(getDb(), user, { includeRemoved: true });
  const waiting = rows.filter((r) => !r.doc.removedAt && !r.doc.fileKey).length;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-teal">Library</h1>
          <p className="mt-1 text-muted">
            Documents every farm can read. {waiting ? `${waiting} ${waiting === 1 ? "is" : "are"} waiting for a file.` : ""}
          </p>
        </div>
        <Link href="/admin/library/new" className={primaryButtonClass}>
          Add document
        </Link>
      </div>
      <LibraryList rows={rows} hrefBase="/admin/library" showRemoved />
    </div>
  );
}
