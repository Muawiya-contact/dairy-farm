export const FARM_LOGO_MAX_INPUT_BYTES = 5 * 1024 * 1024;
export const FARM_LOGO_MAX_DATA_LENGTH = 400_000;

type LogoFileInfo = Pick<File, "type" | "size">;

export function validateFarmLogoFile(file: LogoFileInfo): string | null {
  if (!new Set(["image/png", "image/jpeg", "image/webp"]).has(file.type)) {
    return "PNG, JPG ya WebP logo chunein.";
  }
  if (file.size < 1 || file.size > FARM_LOGO_MAX_INPUT_BYTES) {
    return "Logo 1 byte se 5 MB ke darmiyan hona chahiye.";
  }
  return null;
}

export function isFarmLogoData(value: unknown): value is string {
  return typeof value === "string" && value.length <= FARM_LOGO_MAX_DATA_LENGTH &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

export async function compressFarmLogo(file: File): Promise<string> {
  const issue = validateFarmLogoFile(file);
  if (issue) throw new RangeError(issue);

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 20_000_000) {
      throw new RangeError("Logo ki tasveer bohat bari hai. Chhoti tasveer chunein.");
    }
    const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Logo tayyar nahi hua. Dobara koshish karein.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.84);
    if (!isFarmLogoData(data)) throw new RangeError("Logo compress nahi hua. Doosri tasveer chunein.");
    return data;
  } finally {
    URL.revokeObjectURL(source);
  }
}
