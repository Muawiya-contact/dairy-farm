import { getSupabase } from "./supabase";

export const PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PROFILE_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export function validateProfilePhoto(file: Pick<File, "type" | "size">): string | null {
  if (!(PROFILE_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)) return "JPEG, PNG ya WebP photo chunein.";
  if (file.size <= 0 || file.size > PROFILE_PHOTO_MAX_BYTES) return "Photo 2 MB ya us se chhoti honi chahiye.";
  return null;
}

function extension(file: Pick<File, "type">) {
  return file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
}

export async function signedProfilePhotoUrl(path: string): Promise<string> {
  const { data, error } = await getSupabase().storage.from("profile-photos").createSignedUrl(path, 60 * 30);
  if (error && process.env.NEXT_PUBLIC_APP_ENV === "staging" && process.env.NEXT_PUBLIC_REQUIRE_AUTH === "false") {
    const response = await getSupabase().functions.invoke("assistant-demo-admin", { body: { action: "signed-photo-url", path } });
    if (response.error || response.data?.error || !response.data?.signedUrl) throw response.error ?? new Error(response.data?.error ?? "Photo URL nahi bani.");
    return response.data.signedUrl;
  }
  if (error) throw error;
  return data.signedUrl;
}

export async function uploadStagingOwnerPhoto(file: File): Promise<string> {
  const issue = validateProfilePhoto(file);
  if (issue) throw new RangeError(issue);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const { data, error } = await getSupabase().functions.invoke("assistant-demo-admin", { body: { action: "upload-owner-photo", contentType: file.type, fileBase64: btoa(binary) } });
  if (error || data?.error || !data?.path) throw error ?? new Error(data?.error ?? "Photo upload nahi hui.");
  return data.path;
}

export async function uploadProfilePhoto(folder: string, file: File): Promise<string> {
  const issue = validateProfilePhoto(file);
  if (issue) throw new RangeError(issue);
  const path = `${folder}/${crypto.randomUUID()}.${extension(file)}`;
  const { error } = await getSupabase().storage.from("profile-photos").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

export async function removeProfilePhoto(path: string) {
  const { error } = await getSupabase().storage.from("profile-photos").remove([path]);
  if (error) throw error;
}
