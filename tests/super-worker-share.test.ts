import { describe, expect, it } from "vitest";
import {
  isOwnerLockedSuperWorkerPermission,
  normalizedSuperWorkerPhone,
  superWorkerWhatsAppUrl,
} from "@/components/TeamAssistantsSection";

describe("Super worker WhatsApp draft", () => {
  it("uses the worker phone and includes only the one-time login details", () => {
    const url = new URL(superWorkerWhatsAppUrl({ name: "Ali", phone: "03001234567", pin: "7576" }));
    expect(url.origin + url.pathname).toBe("https://wa.me/923001234567");
    expect(url.searchParams.get("text")).toContain("Login ID: 03001234567");
    expect(url.searchParams.get("text")).toContain("Temporary PIN: 7576");
  });

  it("treats local and international Pakistan numbers as the same login", () => {
    expect(normalizedSuperWorkerPhone("03297316882")).toBe("923297316882");
    expect(normalizedSuperWorkerPhone("+923297316882")).toBe("923297316882");
  });

  it("hides delete controls that are permanently owner-only", () => {
    expect(isOwnerLockedSuperWorkerPermission("galla", "delete")).toBe(true);
    expect(isOwnerLockedSuperWorkerPermission("expenses", "delete")).toBe(true);
    expect(isOwnerLockedSuperWorkerPermission("animals", "delete")).toBe(false);
  });
});
