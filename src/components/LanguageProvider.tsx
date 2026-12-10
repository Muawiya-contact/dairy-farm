"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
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
const fallbackLanguage: LanguageContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: async () => {},
  isSaving: false,
  saveError: false,
  translate: (key, values) => t(DEFAULT_LOCALE, key, values),
};

function readStoredLocale() {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch { return DEFAULT_LOCALE; }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setCurrentLocale] = useState<Locale>(DEFAULT_LOCALE);
  const [userId, setUserId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setCurrentLocale(readStoredLocale()));
    if (!requireAuth) return;
    const client = getSupabase();
    const load = async (id: string | null) => {
      setUserId(id);
      if (!id) return;
      const { data } = await client.from("user_locale_preferences").select("locale").eq("user_id", id).maybeSingle();
      if (isLocale(data?.locale)) setCurrentLocale(data.locale);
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
    setCurrentLocale(next);
    setSaveError(false);
    try { window.localStorage.setItem(LOCALE_STORAGE_KEY, next); } catch { /* Session still changes safely. */ }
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
