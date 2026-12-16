"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { LIBRARY_CATEGORIES, checkLibraryFile, safeFileName } from "@/lib/library";
import { getUploads, isStorageConfigured } from "@/lib/storage";
import { type ActionState, actionError, formObject, zodError } from "@/server/actions";
import {
  createLibraryDocument,
  getLibraryDocument,
  libraryObjectKey,
  removeLibraryDocument,
  restoreLibraryDocument,
  setLibraryFile,
  updateLibraryDocument,
} from "@/server/data";
import type { SessionUser } from "@/server/session";
import { requireZmmcUser } from "@/server/session";

const detailsSchema = z.object({
  title: z.string({ error: "Enter a title." }).min(2, "Enter a title.").max(160, "Keep the title to 160 characters."),
  category: z.enum(LIBRARY_CATEGORIES, { error: "Choose a category." }),
  body: z.string().max(20_000, "Keep the description under 20,000 characters.").optional(),
});

const idSchema = z.uuid();

function revalidateLibrary() {
  revalidatePath("/admin/library", "layout");
  revalidatePath("/library", "layout");
}

/** The chosen file, if any. A browser sends an empty file when none was chosen. */
function chosenFile(formData: FormData): File | null {
  const file = formData.get("file");
  return file instanceof File && file.size > 0 && file.name ? file : null;
}

/** Store the file under the document and record it. Returns an error message, or null when done. */
async function storeFile(user: SessionUser, docId: string, file: File): Promise<string | null> {
  const checked = checkLibraryFile(file.name, file.size);
  if ("error" in checked) return checked.error;
  if (!isStorageConfigured()) return "File storage is not set up on this server, so the file could not be saved.";
  const db = getDb();
  await getLibraryDocument(db, user, docId);
  const name = safeFileName(file.name);
  const key = libraryObjectKey(docId, name);
  await getUploads().upload(key, file, { contentType: checked.type });
  await setLibraryFile(db, user, docId, { key, name, type: checked.type, sizeBytes: file.size });
  return null;
}

export async function createLibraryDocumentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const parsed = detailsSchema.safeParse(formObject(formData));
  if (!parsed.success) return zodError(parsed.error);
  const file = chosenFile(formData);
  if (file) {
    const checked = checkLibraryFile(file.name, file.size);
    if ("error" in checked) return { error: checked.error };
  }
  let id: string;
  try {
    id = (await createLibraryDocument(getDb(), user, parsed.data)).id;
  } catch (error) {
    return actionError(error);
  }
  let uploadFailed = false;
  if (file) {
    try {
      uploadFailed = (await storeFile(user, id, file)) !== null;
    } catch (error) {
      console.error("Library upload failed", error);
      uploadFailed = true;
    }
  }
  revalidateLibrary();
  redirect(`/admin/library/${id}?done=${uploadFailed ? "upload_failed" : "created"}`);
}

export async function updateLibraryDocumentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const id = idSchema.safeParse(formData.get("id"));
  const parsed = detailsSchema.safeParse(formObject(formData));
  if (!id.success) return { error: "That document could not be found." };
  if (!parsed.success) return zodError(parsed.error);
  try {
    await updateLibraryDocument(getDb(), user, id.data, parsed.data);
  } catch (error) {
    return actionError(error);
  }
  revalidateLibrary();
  return { ok: "Details saved." };
}

export async function uploadLibraryFileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireZmmcUser();
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return { error: "That document could not be found." };
  const file = chosenFile(formData);
  if (!file) return { error: "Choose a file to upload." };
  try {
    const error = await storeFile(user, id.data, file);
    if (error) return { error };
  } catch (error) {
    return actionError(error);
  }
  revalidateLibrary();
  redirect(`/admin/library/${id.data}?done=uploaded`);
}

export async function removeLibraryDocumentAction(formData: FormData): Promise<void> {
  const user = await requireZmmcUser();
  const id = idSchema.parse(formData.get("id"));
  await removeLibraryDocument(getDb(), user, id);
  revalidateLibrary();
  redirect(`/admin/library/${id}?done=removed`);
}

export async function restoreLibraryDocumentAction(formData: FormData): Promise<void> {
  const user = await requireZmmcUser();
  const id = idSchema.parse(formData.get("id"));
  await restoreLibraryDocument(getDb(), user, id);
  revalidateLibrary();
  redirect(`/admin/library/${id}?done=restored`);
}
