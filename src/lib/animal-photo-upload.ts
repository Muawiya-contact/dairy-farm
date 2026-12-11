import { ANIMAL_PHOTO_INPUT, MAX_PHOTO_BYTES, animalPhotoFormat } from "./animal-photo-policy.mjs";
import { getSupabase } from "./supabase";

export async function preflightAnimalPhoto(file: File) {
  if (file.size > MAX_PHOTO_BYTES) return "SIZE";
  const prefix = new Uint8Array(await file.slice(0, 256).arrayBuffer());
  return animalPhotoFormat(prefix) ? null : "FORMAT";
}

export async function uploadProcessedAnimalPhoto(animalId: string, file: File) {
  const issue = await preflightAnimalPhoto(file);
  if (issue) throw new Error(issue);
  const supabase = getSupabase();
  const { data: auth } = await supabase.auth.getSession();
  const upload = crypto.randomUUID();
  const path = `${animalId}/${upload}`;
  const temp = supabase.storage.from(ANIMAL_PHOTO_INPUT);
  const { error } = await temp.upload(path, file, { contentType: "application/octet-stream", upsert: false });
  if (error) throw error;
  try {
    const params = new URLSearchParams({ animal: animalId, upload });
    const token = auth.session?.access_token;
    const response = await fetch("/.netlify/functions/animal-photo-process?" + params, {
      method: "POST", headers: token ? { Authorization: "Bearer " + token } : {},
    });
    const body = await response.json() as { code?: string };
    if (!response.ok || !["OK", "CLEANUP"].includes(body.code ?? "")) throw new Error(body.code ?? "PROCESS");
    return {
      cleanupWarning: body.code === "CLEANUP",
      photoPath: animalId + "/" + upload + ".jpg",
      thumbnailPath: animalId + "/thumb/" + upload + ".jpg",
    };
  } finally {
    await temp.remove([path]).catch(() => {});
  }
}
