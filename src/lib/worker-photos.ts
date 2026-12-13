import {
  ANIMAL_PHOTO_MAX_BYTES,
  ANIMAL_PHOTO_MIME_TYPES,
  validateAnimalPhoto,
} from "./animal-photos";
import { getSupabase } from "./supabase";

export {
  ANIMAL_PHOTO_MAX_BYTES as WORKER_PHOTO_MAX_BYTES,
  ANIMAL_PHOTO_MIME_TYPES as WORKER_PHOTO_MIME_TYPES,
};
export const validateWorkerPhoto = validateAnimalPhoto;
export async function signedWorkerPhotoUrl(path: string) {
  const { data, error } = await getSupabase()
    .storage.from("staff-photos")
    .createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

/** CNIC documents stay private; this can only succeed for the farm owner. */
export async function signedWorkerIdCardUrl(path: string) {
  const { data, error } = await getSupabase()
    .storage.from("staff-id-cards")
    .createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}
export async function replaceWorkerPhoto(
  worker: { id: string; updated_at: string; photo_path: string | null },
  file: File,
) {
  const validation = validateWorkerPhoto(file);
  if (validation) throw new RangeError(validation);
  const extension = file.type === "image/png" ? "png" : "jpg";
  const path = `${worker.id}/${crypto.randomUUID()}.${extension}`;
  const storage = getSupabase().storage.from("staff-photos");
  const { error: uploadError } = await storage.upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (uploadError) throw uploadError;
  const { data, error } = await getSupabase()
    .from("staff")
    .update({ photo_path: path })
    .eq("id", worker.id)
    .eq("updated_at", worker.updated_at)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    await storage.remove([path]);
    throw error ?? new Error("STAFF_STALE");
  }
  if (worker.photo_path)
    await storage.remove([worker.photo_path]).catch(() => ({ error: true }));
  return path;
}

export async function uploadWorkerIdCard(
  staffId: string,
  side: "front" | "back",
  file: File,
): Promise<string> {
  const validation = validateWorkerPhoto(file);
  if (validation) throw new RangeError(validation);
  const extension = file.type === "image/png" ? "png" : "jpg";
  const path = `${staffId}/${side}-${crypto.randomUUID()}.${extension}`;
  const { error } = await getSupabase()
    .storage.from("staff-id-cards")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(`WORKER_ID_CARD_UPLOAD: ${error.message}`);
  return path;
}
