import { Field, SelectField, TextAreaField } from "@/components/forms";
import { LIBRARY_ACCEPT, LIBRARY_CATEGORIES, LIBRARY_CATEGORY_LABELS } from "@/lib/library";

const OPTIONS = LIBRARY_CATEGORIES.map((c) => ({ value: c, label: LIBRARY_CATEGORY_LABELS[c] }));

export function LibraryDetailsFields({ title, category, body }: { title?: string; category?: string; body?: string }) {
  return (
    <>
      <Field label="Title" name="title" required maxLength={160} defaultValue={title} />
      <SelectField label="Category" name="category" options={OPTIONS} defaultValue={category ?? "operations_manual"} />
      <TextAreaField
        label="Description (optional)"
        name="body"
        rows={5}
        maxLength={20_000}
        defaultValue={body}
        hint="Shown to farms above the file: what the document covers, or what has changed."
      />
    </>
  );
}

export function LibraryFileField({ label = "File", optional = false }: { label?: string; optional?: boolean }) {
  return (
    <Field
      label={optional ? `${label} (optional)` : label}
      name="file"
      type="file"
      accept={LIBRARY_ACCEPT}
      hint="PDF, Word, Excel, PowerPoint, JPEG or PNG, up to 20 MB."
    />
  );
}
