import { describe, expect, it } from "vitest";
import {
  availableSuperWorkers,
  isOwnerLockedSuperWorkerPermission,
  normalizeSuperWorkerPermissions,
  STANDARD_SUPER_WORKER_PERMISSIONS,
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

  it("does not offer a worker already linked to a Super-worker account", () => {
    const available = availableSuperWorkers(
      [
        { id: "linked", active: true, phone: "03001234567" },
        { id: "free", active: true, phone: "03001234568" },
      ],
      new Set(["linked"]),
    );
    expect(available.map((worker) => worker.id)).toEqual(["free"]);
  });

  it("hides delete controls that are permanently owner-only", () => {
    expect(isOwnerLockedSuperWorkerPermission("galla", "delete")).toBe(true);
    expect(isOwnerLockedSuperWorkerPermission("expenses", "delete")).toBe(true);
    expect(isOwnerLockedSuperWorkerPermission("animals", "delete")).toBe(false);
    expect(isOwnerLockedSuperWorkerPermission("inventory", "create")).toBe(true);
    expect(isOwnerLockedSuperWorkerPermission("inventory", "edit")).toBe(false);
  });

  it("keeps the standard shared rule aligned with owner-only inventory writes", () => {
    expect(STANDARD_SUPER_WORKER_PERMISSIONS["milk.edit"]).toBe(false);
    expect(STANDARD_SUPER_WORKER_PERMISSIONS["inventory.create"]).toBe(false);
    expect(STANDARD_SUPER_WORKER_PERMISSIONS["inventory.edit"]).toBe(false);
    expect(normalizeSuperWorkerPermissions({
      ...STANDARD_SUPER_WORKER_PERMISSIONS,
      "inventory.create": true,
    })["inventory.create"]).toBe(false);
  });

  it("removes write access when an owner hides a module", () => {
    const permissions = normalizeSuperWorkerPermissions({
      ...STANDARD_SUPER_WORKER_PERMISSIONS,
      "animals.view": false,
      "animals.create": true,
      "animals.edit": true,
      "animals.delete": true,
    });

    expect(permissions["animals.view"]).toBe(false);
    expect(permissions["animals.create"]).toBe(false);
    expect(permissions["animals.edit"]).toBe(false);
    expect(permissions["animals.delete"]).toBe(false);
  });
});
