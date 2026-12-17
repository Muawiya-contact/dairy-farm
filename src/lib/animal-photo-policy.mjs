export const MAX_PHOTO_SIZE_MB = 10;
export const MAX_PHOTO_BYTES = MAX_PHOTO_SIZE_MB * 1024 * 1024;
export const ANIMAL_PHOTO_INPUT = "animal-photo-input";
export const ANIMAL_PHOTO_ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif";
export const ANIMAL_UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function animalPhotoFormat(bytes) {
  const ascii = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (bytes[0] === 137 && ascii(1, 4) === "PNG" && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10) return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) return "gif";
  if (bytes.length >= 54 && ascii(0, 2) === "BM") return "bmp";
  if (ascii(4, 8) === "ftyp") {
    const length = Math.min(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0), bytes.length, 256);
    for (let offset = 8; offset + 4 <= length; offset += 4) {
      if (offset !== 12 && ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(ascii(offset, offset + 4))) return "heic";
    }
  }
  return null;
}
