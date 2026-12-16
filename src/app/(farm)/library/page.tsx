import type { Metadata } from "next";
import { LibraryList } from "@/components/library/LibraryParts";
import { SectionTabs } from "@/components/SectionTabs";
import { getDb } from "@/db/client";
import { listLibrary } from "@/server/data";
import { requireFarmUser } from "@/server/session";

export const metadata: Metadata = { title: "Library" };

export default async function LibraryPage() {
  const user = await requireFarmUser();
  const rows = await listLibrary(getDb(), user);
  return (
    <div className="space-y-6">
      <SectionTabs section="support" current="/library" money={false} />
      <div>
        <h1 className="font-serif text-3xl font-semibold text-teal">Library</h1>
        <p className="mt-1 text-muted">ZMMC&apos;s operations manual, HACCP documents and rearing policy.</p>
      </div>
      <LibraryList rows={rows} hrefBase="/library" />
    </div>
  );
}
