import { afterEach, describe, expect, it, vi } from "vitest";
import { requestWithTimeout } from "../../src/lib/request";

afterEach(() => vi.useRealTimers());

describe("bounded settings requests", () => {
  it("aborts the request and returns the configured timeout error", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const pending = requestWithTimeout((requestSignal) => {
      signal = requestSignal;
      return new Promise<never>(() => undefined);
    }, undefined, 25, "SETTINGS_WRITE_TIMEOUT");
    const assertion = expect(pending).rejects.toThrow("SETTINGS_WRITE_TIMEOUT");

    await vi.advanceTimersByTimeAsync(25);
    await assertion;
    expect(signal?.aborted).toBe(true);
  });
});
