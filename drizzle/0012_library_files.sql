ALTER TABLE "library_documents" ADD COLUMN "file_key" text;--> statement-breakpoint
ALTER TABLE "library_documents" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "library_documents" ADD COLUMN "file_type" text;--> statement-breakpoint
ALTER TABLE "library_documents" ADD COLUMN "file_size_bytes" integer;--> statement-breakpoint
ALTER TABLE "library_documents" ADD COLUMN "file_uploaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "library_documents" ADD COLUMN "file_uploaded_by" text;--> statement-breakpoint
ALTER TABLE "library_documents" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "library_documents" ADD COLUMN "removed_by" text;--> statement-breakpoint
ALTER TABLE "library_documents" ADD CONSTRAINT "library_documents_file_uploaded_by_users_id_fk" FOREIGN KEY ("file_uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_documents" ADD CONSTRAINT "library_documents_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_documents" ADD CONSTRAINT "library_documents_file_complete" CHECK (("library_documents"."file_key" is null and "library_documents"."file_name" is null and "library_documents"."file_type" is null and "library_documents"."file_size_bytes" is null and "library_documents"."file_uploaded_at" is null and "library_documents"."file_uploaded_by" is null)
      or ("library_documents"."file_key" is not null and "library_documents"."file_name" is not null and "library_documents"."file_type" is not null and "library_documents"."file_size_bytes" is not null and "library_documents"."file_uploaded_at" is not null and "library_documents"."file_uploaded_by" is not null));--> statement-breakpoint
ALTER TABLE "library_documents" ADD CONSTRAINT "library_documents_removed_complete" CHECK (("library_documents"."removed_at" is null) = ("library_documents"."removed_by" is null));--> statement-breakpoint
-- Placeholder documents, one per category, until ZMMC uploads the real files.
-- Created under the first ZMMC admin; skipped where there is none (for example in tests).
INSERT INTO "library_documents" ("title", "category", "created_by", "updated_by")
SELECT p.title, p.category::"library_category", a.id, a.id
FROM (VALUES ('Operations manual', 'operations_manual', 1), ('HACCP', 'haccp', 2), ('Rearing policy', 'rearing_policy', 3)) AS p(title, category, n)
CROSS JOIN (SELECT "id" FROM "users" WHERE "role" = 'zmmc_admin' ORDER BY "created_at" LIMIT 1) AS a
WHERE NOT EXISTS (SELECT 1 FROM "library_documents" d WHERE d."category" = p.category::"library_category")
ORDER BY p.n;
