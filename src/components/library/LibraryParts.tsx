import Link from "next/link";
import { cardClass, linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { LIBRARY_CATEGORIES, LIBRARY_CATEGORY_LABELS, fileKindLabel, formatBytes } from "@/lib/library";
import type { LibraryDocument } from "@/server/data";

type Row = { doc: LibraryDocument; updatedByName: string };

/** The file line for a document: kind, size and date, or "File to follow". */
export function FileSummary({ doc }: { doc: LibraryDocument }) {
  if (!doc.fileName || !doc.fileSizeBytes || !doc.fileUploadedAt) {
    return <span className="inline-flex rounded-full bg-cream px-2 py-0.5 text-xs font-medium text-ink">File to follow</span>;
  }
  return (
    <span className="text-sm text-muted">
      {fileKindLabel(doc.fileName)}, {formatBytes(doc.fileSizeBytes)}, updated {formatDate(doc.fileUploadedAt)}
    </span>
  );
}

/** Documents grouped under their category headings. */
export function LibraryList({ rows, hrefBase, showRemoved = false }: { rows: Row[]; hrefBase: string; showRemoved?: boolean }) {
  if (!rows.length) return <p className="text-muted">No documents yet.</p>;
  return (
    <div className="space-y-8">
      {LIBRARY_CATEGORIES.map((category) => {
        const docs = rows.filter((r) => r.doc.category === category);
        if (!docs.length) return null;
        return (
          <section key={category} aria-labelledby={`cat-${category}`} className="space-y-3">
            <h2 id={`cat-${category}`} className="font-serif text-2xl font-semibold text-teal">
              {LIBRARY_CATEGORY_LABELS[category]}
            </h2>
            <ul className="space-y-2">
              {docs.map(({ doc }) => (
                <li key={doc.id} className={`${cardClass} ${doc.removedAt ? "opacity-70" : ""}`}>
                  <Link href={`${hrefBase}/${doc.id}`} className={`${linkClass} text-lg`}>
                    {doc.title}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <FileSummary doc={doc} />
                    {showRemoved && doc.removedAt ? (
                      <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-900">Removed</span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Open and download buttons for a document's file. */
export function FileButtons({ doc }: { doc: LibraryDocument }) {
  if (!doc.fileKey) {
    return <p className="text-muted">The file for this document will be added by ZMMC. Check back later.</p>;
  }
  const href = `/api/library/${doc.id}/file`;
  return (
    <div className="flex flex-wrap gap-3">
      <a href={href} target="_blank" rel="noopener" className={primaryButtonClass}>
        Open
      </a>
      <a href={`${href}?download`} className={secondaryButtonClass}>
        Download
      </a>
    </div>
  );
}

/** The document's description, as written (line breaks kept). */
export function DocBody({ doc }: { doc: LibraryDocument }) {
  if (!doc.bodyMarkdown) return null;
  return <div className="max-w-prose whitespace-pre-line text-ink">{doc.bodyMarkdown}</div>;
}
