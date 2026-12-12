import { afterEach, expect, it, vi } from "vitest";
import { withTimeout } from "@/lib/async";

afterEach(() => vi.useRealTimers());

it("resolves the operation and clears the timeout", async () => {
  vi.useFakeTimers();
  await expect(withTimeout(Promise.resolve("ready"), 30)).resolves.toBe("ready");
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects a stalled export with a recognizable timeout error", async () => {
  vi.useFakeTimers();
  const pending = withTimeout(new Promise<never>(() => {}), 30);
  const rejected = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
  await vi.advanceTimersByTimeAsync(30);
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
});
