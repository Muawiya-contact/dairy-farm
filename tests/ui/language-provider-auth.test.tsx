import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LanguageProvider, useLanguage } from "@/components/LanguageProvider";
import { LOCALE_STORAGE_KEY } from "@/lib/i18n";

const supabaseMock = vi.hoisted(() => ({ getSupabase: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getSupabase: supabaseMock.getSupabase }));

function LanguageProbe() {
  const { locale, setLocale, isReady, isSaving, saveError, loadError } = useLanguage();
  return (
    <>
      <span data-testid="locale">{locale}</span>
      <span data-testid="ready">{String(isReady)}</span>
      <span data-testid="saving">{String(isSaving)}</span>
      <span data-testid="save-error">{String(saveError)}</span>
      <span data-testid="load-error">{String(loadError)}</span>
      <button onClick={() => void setLocale("roman-urdu")}>Use Roman Urdu</button>
    </>
  );
}

let upsert: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_REQUIRE_AUTH", "true");
  window.localStorage.clear();
  upsert = vi.fn(() => ({ abortSignal: vi.fn(() => Promise.resolve({ error: null })) }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it("loads and saves a language preference for the signed-in user", async () => {
  let resolvePreference: ((result: { data: { locale: string }; error: null }) => void) | undefined;
  const maybeSingle = vi.fn(() => new Promise<{ data: { locale: string }; error: null }>((resolve) => { resolvePreference = resolve; }));
  const auth = {
    getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-a" } }, error: null }),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  };
  const preferenceQuery = { abortSignal: vi.fn(() => ({ maybeSingle })) };
  supabaseMock.getSupabase.mockReturnValue({
    auth,
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => preferenceQuery) })),
      upsert,
    })),
  } as never);

  window.localStorage.setItem(LOCALE_STORAGE_KEY, "english");
  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);

  expect(screen.getByTestId("locale")).toHaveTextContent("roman-urdu");
  await waitFor(() => expect(maybeSingle).toHaveBeenCalledOnce());
  resolvePreference?.({ data: { locale: "english" }, error: null });
  await waitFor(() => expect(screen.getByTestId("locale")).toHaveTextContent("english"));
  expect(screen.getByTestId("ready")).toHaveTextContent("true");
  await waitFor(() => expect(document.documentElement.lang).toBe("en"));

  fireEvent.click(screen.getByRole("button", { name: "Use Roman Urdu" }));
  await waitFor(() => expect(upsert).toHaveBeenCalledWith(
    { user_id: "user-a", locale: "roman-urdu" },
    { onConflict: "user_id" },
  ));
  await waitFor(() => expect(screen.getByTestId("saving")).toHaveTextContent("false"));
  expect(screen.getByTestId("locale")).toHaveTextContent("roman-urdu");
  await waitFor(() => expect(document.documentElement.lang).toBe("ur-Latn"));
  expect(screen.getByTestId("save-error")).toHaveTextContent("false");
});

it("keeps the newer account language when an older preference request finishes late", async () => {
  const pending = new Map<string, (result: { data: { locale: string } | null; error: null }) => void>();
  let emitAuthChange: ((id: string | null) => void) | undefined;
  const auth = {
    getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-a" } }, error: null }),
    onAuthStateChange: vi.fn((callback: (event: string, session: { user: { id: string } } | null) => void) => {
      emitAuthChange = (id) => callback("SIGNED_IN", id ? { user: { id } } : null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
  };
  supabaseMock.getSupabase.mockReturnValue({
    auth,
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn((_column: string, id: string) => ({
          abortSignal: vi.fn(() => ({ maybeSingle: () => new Promise((resolve) => pending.set(id, resolve)) })),
        })),
      })),
      upsert,
    })),
  } as never);

  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);
  await waitFor(() => expect(pending.has("user-a")).toBe(true));
  emitAuthChange?.("user-b");
  await waitFor(() => expect(pending.has("user-b")).toBe(true));

  pending.get("user-b")?.({ data: { locale: "roman-urdu" }, error: null });
  await waitFor(() => expect(screen.getByTestId("locale")).toHaveTextContent("roman-urdu"));
  pending.get("user-a")?.({ data: { locale: "english" }, error: null });

  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  expect(screen.getByTestId("locale")).toHaveTextContent("roman-urdu");
});

it("uses the default language when a newly signed-in account has no saved preference", async () => {
  const maybeSingle = vi.fn()
    .mockResolvedValueOnce({ data: { locale: "english" }, error: null })
    .mockResolvedValueOnce({ data: null, error: null });
  let emitAuthChange: ((id: string | null) => void) | undefined;
  const auth = {
    getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-a" } }, error: null }),
    onAuthStateChange: vi.fn((callback: (event: string, session: { user: { id: string } } | null) => void) => {
      emitAuthChange = (id) => callback(id ? "SIGNED_IN" : "SIGNED_OUT", id ? { user: { id } } : null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
  };
  const preferenceQuery = { abortSignal: vi.fn(() => ({ maybeSingle })) };
  supabaseMock.getSupabase.mockReturnValue({
    auth,
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => preferenceQuery) })),
      upsert,
    })),
  } as never);

  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);
  await waitFor(() => expect(screen.getByTestId("locale")).toHaveTextContent("english"));
  emitAuthChange?.("user-b");

  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  expect(maybeSingle).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId("locale")).toHaveTextContent("roman-urdu");
  await waitFor(() => expect(document.documentElement.lang).toBe("ur-Latn"));
});

it("reports a failed preference write and always clears the saving state", async () => {
  const maybeSingle = vi.fn().mockResolvedValue({ data: { locale: "english" }, error: null });
  upsert.mockImplementationOnce(() => ({ abortSignal: () => Promise.reject(new Error("offline")) }));
  const preferenceQuery = { abortSignal: vi.fn(() => ({ maybeSingle })) };
  supabaseMock.getSupabase.mockReturnValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-a" } }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => preferenceQuery) })),
      upsert,
    })),
  } as never);

  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);
  await waitFor(() => expect(screen.getByTestId("locale")).toHaveTextContent("english"));
  fireEvent.click(screen.getByRole("button", { name: "Use Roman Urdu" }));

  await waitFor(() => expect(screen.getByTestId("save-error")).toHaveTextContent("true"));
  expect(screen.getByTestId("saving")).toHaveTextContent("false");
  expect(screen.getByTestId("locale")).toHaveTextContent("roman-urdu");
});
