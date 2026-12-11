import { describe, expect, it } from "vitest";
import { formatWorkerPhone, hasSuperWorkerPhone, normalizeCnic, normalizeWorkerPhone, validateWorker } from "@/lib/workers";
import { validateWorkerPhoto } from "@/lib/worker-photos";
import { isSecureAssistantPin } from "@/lib/assistant-pin";

describe("worker form validation", () => {
  it("normalizes accepted Pakistan mobile formats", () => {
    expect(normalizeWorkerPhone("03001234567")).toBe("03001234567");
    expect(normalizeWorkerPhone("0300-1234567")).toBe("03001234567");
    expect(normalizeWorkerPhone("+923001234567")).toBe("03001234567");
    expect(formatWorkerPhone("03001234567")).toBe("0300 1234567");
  });

  it("rejects non-mobile numbers and normalizes CNIC", () => {
    expect(() => normalizeWorkerPhone("0421234567")).toThrow(/11 digit mobile/);
    expect(normalizeCnic("1234512345671")).toBe("12345-1234567-1");
    expect(() => normalizeCnic("123")).toThrow(/13 digits/);
  });

  it("only allows a valid staff mobile number to be used for Super worker login", () => {
    expect(hasSuperWorkerPhone("03001234567")).toBe(true);
    expect(hasSuperWorkerPhone("+923001234567")).toBe(true);
    expect(hasSuperWorkerPhone(null)).toBe(false);
    expect(hasSuperWorkerPhone("03001234")).toBe(false);
    expect(hasSuperWorkerPhone("0421234567")).toBe(false);
  });

  it("rejects obvious PINs when creating or resetting Super worker access", () => {
    for (const pin of ["0000", "1111", "1234", "4321", "12a4", "12345"]) expect(isSecureAssistantPin(pin)).toBe(false);
    expect(isSecureAssistantPin("4829")).toBe(true);
  });

  it("requires a non-future date, whole salary and role", () => {
    expect(validateWorker({ name: "Imran Ali", phone: "03001234567", role: "Gwala", email: "IMRAN@EXAMPLE.COM", joined_on: "2026-12-11", monthly_salary: "25000" }, "2026-12-11"))
      .toMatchObject({ phone: "03001234567", email: "imran@example.com", monthly_salary: 25000 });
    expect(() => validateWorker({ name: "I", phone: "0300", role: "", email: "no", joined_on: "2026-12-12", monthly_salary: "2.5" }, "2026-12-11")).toThrow();
    expect(() => validateWorker({ name: "Imran123", phone: "03001234567", role: "Gwala", email: "", joined_on: "2026-12-11", monthly_salary: "25000" }, "2026-12-11")).toThrow(/Naam/);
  });

  it("accepts only non-empty JPEG or PNG worker photos up to 5 MB", () => {
    expect(validateWorkerPhoto({ type: "image/png", size: 1024 } as File)).toBeNull();
    expect(validateWorkerPhoto({ type: "image/jpeg", size: 5 * 1024 * 1024 } as File)).toBeNull();
    expect(validateWorkerPhoto({ type: "image/webp", size: 1024 } as File)).toMatch(/JPEG ya PNG/);
    expect(validateWorkerPhoto({ type: "image/png", size: 5 * 1024 * 1024 + 1 } as File)).toMatch(/5 MB/);
  });
});
