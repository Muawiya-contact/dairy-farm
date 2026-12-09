import { expect, test } from "vitest";
import { decodeHistoricalCsv } from "../src/lib/historical-template-file";

test("historical CSV accepts a UTF-8 BOM and preserves quoted multiline cells", () => {
  const csv = "\uFEFFcustomer_name,record_id\r\n\"Demo, Buyer\",bill-1\r\n\"first line\nsecond line\",bill-2\r\n";
  expect(decodeHistoricalCsv(new TextEncoder().encode(csv).buffer)).toEqual([
    ["customer_name", "record_id"],
    ["Demo, Buyer", "bill-1"],
    ["first line\nsecond line", "bill-2"],
  ]);
});

test("historical CSV rejects invalid UTF-8 with a specific file-format message", () => {
  expect(() => decodeHistoricalCsv(new Uint8Array([0xff]).buffer)).toThrow(
    "CSV ko UTF-8 encoding mein save karke dobara upload karein.",
  );
});
