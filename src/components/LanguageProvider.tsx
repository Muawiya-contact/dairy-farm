"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { getSupabase } from "@/lib/supabase";
import { requestWithTimeout } from "@/lib/request";
import { DEFAULT_LOCALE, isLocale, LOCALE_STORAGE_KEY, t, type Locale } from "@/lib/i18n";

type LanguageContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => Promise<void>;
  retryLoad: () => void;
  isReady: boolean;
  isSaving: boolean;
  saveError: boolean;
  loadError: boolean;
  translate: (key: string, values?: Record<string, string | number>) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);
const requiresAuth = () => process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true";
const localeChangeEvent = "dairy-locale-change";
let fallbackLocale = DEFAULT_LOCALE;
let hasMemoryLocale = false;
const fallbackLanguage: LanguageContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: async () => {},
  retryLoad: () => {},
  isReady: true,
  isSaving: false,
  saveError: false,
  loadError: false,
  translate: (key, values) => t(DEFAULT_LOCALE, key, values),
};

function subscribeToLocaleChanges(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(localeChangeEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(localeChangeEvent, onChange);
  };
}

function readStoredLocale() {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : hasMemoryLocale ? fallbackLocale : DEFAULT_LOCALE;
  } catch { return fallbackLocale; }
}

function saveStoredLocale(locale: Locale) {
  fallbackLocale = locale;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    hasMemoryLocale = false;
  } catch {
    hasMemoryLocale = true;
  }
  window.dispatchEvent(new Event(localeChangeEvent));
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isReady, setIsReady] = useState(() => !requiresAuth());
  const localeSnapshot = useCallback(
    () => requiresAuth() && !isReady ? DEFAULT_LOCALE : readStoredLocale(),
    [isReady],
  );
  const locale = useSyncExternalStore(subscribeToLocaleChanges, localeSnapshot, () => DEFAULT_LOCALE);
  const [userId, setUserId] = useState<string | null>(null);
  const currentUserId = useRef<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!requiresAuth()) return;
    const client = getSupabase();
    let disposed = false;
    let requestVersion = 0;
    let authEventVersion = 0;
    let activeUserId: string | null | undefined;

    const load = async (id: string | null) => {
      if (activeUserId === id) return;
      activeUserId = id;
      const thisRequest = ++requestVersion;
      currentUserId.current = id;
      setUserId(id);
      setSaveError(false);
      setLoadError(false);
      setIsSaving(false);
      // In authenticated mode the preference belongs to the current account.
      // Do not briefly reuse a previous account's cached language.
      saveStoredLocale(DEFAULT_LOCALE);
      if (!id) {
        setIsReady(true);
        return;
      }

      setIsReady(false);
      try {
        // Supabase auth listeners run under an internal lock. This request is
        // made after the listener callback returns, never from inside it.
        const { data, error } = await requestWithTimeout(async (signal) => await client.from("user_locale_preferences").select("locale").eq("user_id", id).abortSignal(signal).maybeSingle());
        if (disposed || thisRequest !== requestVersion) return;
        if (error) {
          setLoadError(true);
        } else {
          saveStoredLocale(isLocale(data?.locale) ? data.locale : DEFAULT_LOCALE);
        }
      } catch {
        if (disposed || thisRequest !== requestVersion) return;
        setLoadError(true);
      } finally {
        if (!disposed && thisRequest === requestVersion) setIsReady(true);
      }
    };

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      authEventVersion += 1;
      const id = session?.user.id ?? null;
      window.setTimeout(() => { if (!disposed) void load(id); }, 0);
    });
    const initialAuthEventVersion = authEventVersion;
    void requestWithTimeout(() => client.auth.getUser()).then(({ data, error }) => {
      if (disposed || authEventVersion !== initialAuthEventVersion) return;
      if (error) {
        setLoadError(true);
        setIsReady(true);
        return;
      }
      void load(data.user?.id ?? null);
    }).catch(() => {
      if (disposed || authEventVersion !== initialAuthEventVersion) return;
      setLoadError(true);
      setIsReady(true);
    });

    return () => {
      disposed = true;
      requestVersion += 1;
      listener.subscription.unsubscribe();
    };
  }, [loadAttempt]);

  useEffect(() => {
    document.documentElement.lang = locale === "english" ? "en" : "ur-Latn";
    document.documentElement.dir = "ltr";
  }, [locale]);

  const setLocale = useCallback(async (next: Locale) => {
    if (requiresAuth() && (!isReady || !userId)) return;
    saveStoredLocale(next);
    setSaveError(false);
    setLoadError(false);
    if (!requiresAuth() || !userId) return;
    const savingUserId = userId;
    setIsSaving(true);
    try {
      const { error } = await requestWithTimeout(async (signal) => await getSupabase().from("user_locale_preferences").upsert({ user_id: userId, locale: next }, { onConflict: "user_id" }).abortSignal(signal));
      if (error && currentUserId.current === savingUserId) setSaveError(true);
    } catch {
      if (currentUserId.current === savingUserId) setSaveError(true);
    } finally {
      if (currentUserId.current === savingUserId) setIsSaving(false);
    }
  }, [isReady, userId]);

  const retryLoad = useCallback(() => setLoadAttempt((attempt) => attempt + 1), []);

  const value = useMemo<LanguageContextValue>(() => ({
    locale, setLocale, retryLoad, isReady, isSaving, saveError, loadError,
    translate: (key, values) => t(locale, key, values),
  }), [locale, setLocale, retryLoad, isReady, isSaving, saveError, loadError]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const value = useContext(LanguageContext);
  // Leaf components are also rendered alone by PDF/UI tests; production is always
  // wrapped by LanguageProvider in the root layout.
  return value ?? fallbackLanguage;
}
