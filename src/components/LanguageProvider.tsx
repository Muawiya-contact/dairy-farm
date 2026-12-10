"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { getSupabase } from "@/lib/supabase";
import { DEFAULT_LOCALE, isLocale, LOCALE_STORAGE_KEY, t, type Locale } from "@/lib/i18n";

type LanguageContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => Promise<void>;
  isSaving: boolean;
  saveError: boolean;
  translate: (key: string, values?: Record<string, string | number>) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);
const requireAuth = process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true";
const localeChangeEvent = "dairy-locale-change";
let fallbackLocale = DEFAULT_LOCALE;
let hasMemoryLocale = false;
const fallbackLanguage: LanguageContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: async () => {},
  isSaving: false,
  saveError: false,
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
  const locale = useSyncExternalStore(subscribeToLocaleChanges, readStoredLocale, () => DEFAULT_LOCALE);
  const [userId, setUserId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    if (!requireAuth) return;
    const client = getSupabase();
    const load = async (id: string | null) => {
      setUserId(id);
      if (!id) return;
      const { data } = await client.from("user_locale_preferences").select("locale").eq("user_id", id).maybeSingle();
      if (isLocale(data?.locale)) saveStoredLocale(data.locale);
    };
    void client.auth.getUser().then(({ data }) => load(data.user?.id ?? null));
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => { void load(session?.user.id ?? null); });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale === "english" ? "en" : "ur-Latn";
    document.documentElement.dir = "ltr";
  }, [locale]);

  const setLocale = useCallback(async (next: Locale) => {
    saveStoredLocale(next);
    setSaveError(false);
    if (!requireAuth || !userId) return;
    setIsSaving(true);
    const { error } = await getSupabase().from("user_locale_preferences").upsert({ user_id: userId, locale: next }, { onConflict: "user_id" });
    setIsSaving(false);
    if (error) setSaveError(true);
  }, [userId]);

  const value = useMemo<LanguageContextValue>(() => ({
    locale, setLocale, isSaving, saveError,
    translate: (key, values) => t(locale, key, values),
  }), [locale, setLocale, isSaving, saveError]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const value = useContext(LanguageContext);
  // Leaf components are also rendered alone by PDF/UI tests; production is always
  // wrapped by LanguageProvider in the root layout.
  return value ?? fallbackLanguage;
}
