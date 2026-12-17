import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import decodeHeic from "heic-decode";
import bmp from "bmp-js";
import { ANIMAL_PHOTO_INPUT, ANIMAL_UPLOAD_ID, MAX_PHOTO_BYTES, animalPhotoFormat } from "../../src/lib/animal-photo-policy.mjs";

const maxPixels = 24_000_000;
const response = (status, code) => new Response(JSON.stringify({ code }), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function checkDimensions(width, height) {
  if (!width || !height || width * height > maxPixels) throw new Error("BAD_IMAGE_DIMENSIONS");
}

export async function processAnimalPhoto(buffer) {
  if (buffer.length > MAX_PHOTO_BYTES) throw new Error("BAD_IMAGE_SIZE");
  const format = animalPhotoFormat(buffer);
  if (!format) throw new Error("BAD_IMAGE_FORMAT");
  let image;
  if (format === "heic") {
    const frames = await decodeHeic.all({ buffer });
    try {
      checkDimensions(frames[0].width, frames[0].height);
      const { data, width, height } = await frames[0].decode();
      image = sharp(data, { raw: { width, height, channels: 4 }, limitInputPixels: maxPixels });
    } finally {
      frames.dispose();
    }
  } else if (format === "bmp") {
    checkDimensions(buffer.readUInt32LE(18), Math.abs(buffer.readInt32LE(22)));
    const { data, width, height } = bmp.decode(buffer);
    const rgb = Buffer.alloc(width * height * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      rgb[j] = data[i + 3];
      rgb[j + 1] = data[i + 2];
      rgb[j + 2] = data[i + 1];
    }
    image = sharp(rgb, { raw: { width, height, channels: 3 }, limitInputPixels: maxPixels });
  } else {
    image = sharp(buffer, { limitInputPixels: maxPixels, failOn: "warning" }).autoOrient();
  }

  return await Promise.all([1280, 400].map((size) => image.clone()
    .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: size === 400 ? 78 : 85 })
    .toBuffer()));
}

export default async function handler(request) {
  if (request.method !== "POST") return response(405, "METHOD");
  const url = new URL(request.url);
  const animalId = url.searchParams.get("animal");
  const upload = url.searchParams.get("upload");
  if (!ANIMAL_UPLOAD_ID.test(animalId ?? "") || !ANIMAL_UPLOAD_ID.test(upload ?? "")) return response(400, "PATH");
  const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!endpoint || !key) return response(503, "UNAVAILABLE");
  const authorization = request.headers.get("Authorization");
  if (!authorization && process.env.NEXT_PUBLIC_APP_ENV !== "staging") return response(401, "AUTH");
  const db = createClient(endpoint, key, { global: { headers: authorization ? { Authorization: authorization } : {} },
    auth: { autoRefreshToken: false, persistSession: false } });
  const temp = db.storage.from(ANIMAL_PHOTO_INPUT);
  const input = animalId + "/" + upload;
  const { data: animal, error: animalError } = await db.from("animals")
    .select("id,updated_at,photo_path,photo_thumb_path").eq("id", animalId).maybeSingle();
  if (animalError || !animal) return response(403, "AUTH");

  const mainPath = animalId + "/" + upload + ".jpg";
  const thumbPath = animalId + "/thumb/" + upload + ".jpg";
  if (animal.photo_path === mainPath && animal.photo_thumb_path === thumbPath) return response(200, "OK");
  const media = db.storage.from("animal-photos");
  const written = [];
  try {
    const download = await temp.download(input);
    if (download.error) return response(404, "INPUT");
    if (download.data.size > MAX_PHOTO_BYTES) return response(413, "SIZE");
    let processed;
    try { processed = await processAnimalPhoto(Buffer.from(await download.data.arrayBuffer())); }
    catch { return response(415, "FORMAT"); }
    for (const [index, path] of [mainPath, thumbPath].entries()) {
      const { error } = await media.upload(path, processed[index], { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      written.push(path);
    }
    const { data, error } = await db.from("animals")
      .update({ photo_path: mainPath, photo_thumb_path: thumbPath })
      .eq("id", animalId).eq("updated_at", animal.updated_at).select("id").maybeSingle();
    if (error || !data) {
      await media.remove(written);
      return response(409, "STALE");
    }
    const previous = [animal.photo_path, animal.photo_thumb_path].filter(Boolean);
    if (previous.length) {
      const { error: cleanupError } = await media.remove(previous).catch(() => ({ error: true }));
      if (cleanupError) return response(200, "CLEANUP");
    }
    return response(200, "OK");
  } catch {
    if (written.length) await media.remove(written).catch(() => {});
    return response(500, "PROCESS");
  } finally {
    await temp.remove([input]).catch(() => {});
  }
}
