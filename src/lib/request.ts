export const SETTINGS_REQUEST_TIMEOUT_MS = 12_000;

/** Bound Supabase reads and cancel their underlying fetch when the view closes or times out. */
export async function requestWithTimeout<T>(
  run: (signal: AbortSignal) => PromiseLike<T>,
  parentSignal?: AbortSignal,
  timeoutMs = SETTINGS_REQUEST_TIMEOUT_MS,
  timeoutCode = "SETTINGS_REQUEST_TIMEOUT",
): Promise<T> {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parentSignal?.reason);
  parentSignal?.addEventListener("abort", abortFromParent, { once: true });
  if (parentSignal?.aborted) abortFromParent();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error(timeoutCode);
      reject(error);
      controller.abort(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve(run(controller.signal)), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
    parentSignal?.removeEventListener("abort", abortFromParent);
  }
}
