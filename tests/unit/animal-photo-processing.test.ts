import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { animalPhotoFormat, MAX_PHOTO_BYTES } from "@/lib/animal-photo-policy.mjs";
import { processAnimalPhoto } from "../../netlify/functions/animal-photo-process.mjs";

const pixels = { create: { width: 1600, height: 800, channels: 3 as const, background: "#536b44" } };

describe("Animal photo processing", () => {
  it.each(["jpeg", "png", "webp", "gif"] as const)("converts %s to bounded JPEGs", async (format) => {
    const source = await sharp(pixels).toFormat(format).toBuffer();
    expect(animalPhotoFormat(source)).toBe(format);
    const [photo, thumbnail] = await processAnimalPhoto(source);
    expect(await sharp(photo).metadata()).toMatchObject({ format: "jpeg", width: 1280, height: 640 });
    expect(await sharp(thumbnail).metadata()).toMatchObject({ format: "jpeg", width: 400, height: 200 });
  });

  it("auto-orients JPEGs and drops EXIF", async () => {
    const source = await sharp(pixels).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const [photo] = await processAnimalPhoto(source);
    const result = await sharp(photo).metadata();
    expect(result).toMatchObject({ width: 640, height: 1280 });
    expect(result.exif).toBeUndefined();
  });

  it("decodes a 24-bit BMP", async () => {
    const image = Buffer.alloc(58);
    image.write("BM");
    image.writeUInt32LE(58, 2);
    image.writeUInt32LE(54, 10);
    image.writeUInt32LE(40, 14);
    image.writeUInt32LE(1, 18);
    image.writeUInt32LE(1, 22);
    image.writeUInt16LE(1, 26);
    image.writeUInt16LE(24, 28);
    image[56] = 255;
    const [photo] = await processAnimalPhoto(image);
    expect(await sharp(photo).metadata()).toMatchObject({ format: "jpeg", width: 1, height: 1 });
  });

  it("decodes a synthetic HEIC photo and returns browser-ready JPEG", async () => {
    const original = readFileSync("tests/fixtures/animal-photo.heic");
    expect(animalPhotoFormat(original)).toBe("heic");
    const [photo] = await processAnimalPhoto(original);
    expect(await sharp(photo).metadata()).toMatchObject({ format: "jpeg", width: 64, height: 80 });
  });

  it("accepts a JPEG just under the byte limit", async () => {
    const source = await sharp(pixels).jpeg().toBuffer();
    const padded = Buffer.alloc(MAX_PHOTO_BYTES - 1);
    source.copy(padded);
    const [photo] = await processAnimalPhoto(padded);
    expect(await sharp(photo).metadata()).toMatchObject({ width: 1280, height: 640 });
  });

  it("rejects invalid content and the byte limit even when called directly", async () => {
    await expect(processAnimalPhoto(Buffer.from("plain text"))).rejects.toThrow("BAD_IMAGE_FORMAT");
    await expect(processAnimalPhoto(Buffer.from([255, 216, 255]))).rejects.toThrow();
    await expect(processAnimalPhoto(Buffer.alloc(MAX_PHOTO_BYTES + 1))).rejects.toThrow("BAD_IMAGE_SIZE");
  });
});
