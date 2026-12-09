import { parseCsv } from "./import-preview";

export function decodeHistoricalCsv(bytes: ArrayBuffer): string[][] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new RangeError("CSV ko UTF-8 encoding mein save karke dobara upload karein.");
  }
  return parseCsv(text);
}
