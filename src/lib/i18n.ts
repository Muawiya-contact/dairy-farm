export const LOCALES = ["english", "roman-urdu"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "roman-urdu";
export const LOCALE_STORAGE_KEY = "dairy-user-locale";

type TranslationMap = Record<string, string>;

const romanUrdu: TranslationMap = {
  "language.title": "Language & Localization",
  "language.description": "App ki zabaan sirf aap ke liye badlegi. Farm ka data, naam aur hisaab kabhi nahi badlega.",
  "language.english": "English",
  "language.romanUrdu": "Roman Urdu",
  "language.saving": "Zabaan save ho rahi hai…",
  "language.saved": "Aap ki zabaan save ho gayi.",
  "language.error": "Zabaan save nahi hui. Dobara koshish karein.",
  "language.loading": "Aap ki saved zabaan load ho rahi hai…",
  "language.loadError": "Saved zabaan load nahi hui. Dobara select karke save karein.",
  "nav.home": "Home",
  "nav.animals": "Janwar",
  "nav.milk": "Doodh",
  "nav.khata": "Khata",
  "nav.galla": "Galla",
  "nav.expenses": "Kharcha",
  "nav.inventory": "Inventory",
  "nav.breeding": "Breeding & AI",
  "nav.workers": "Mazdoor",
  "nav.reports": "Reports",
  "nav.settings": "Settings",
  "nav.signOut": "Bahar niklein",
  "nav.farmAccounts": "Farm khata",
  "nav.loading": "Page khul raha hai…",
  "shell.bookkeeping": "Hisaab kitaab",
  "shell.demoWarning": "DEMO: yeh asli data nahi. Asli maloomat yahan na likhein.",
  "shell.closeDemoWarning": "Demo warning band karein",
  "settings.title": "Settings",
  "settings.subtitle": "Farm ki maloomat",
  "settings.language": "Language & Localization",
  "settings.open": "Settings kholein",
  "settings.farm": "Farm",
  "settings.milk": "Doodh ke auqaat",
  "settings.breeding": "Nasl ke din",
  "settings.accounts": "Accounts",
  "settings.month": "Maheena band",
  "settings.data": "Import / Backup / Export",
  "auth.checking": "Account check ho raha hai…",
  "auth.signInDescription": "Farm ke asal data ke liye apne account se sign in karein.",
  "auth.email": "Email",
  "auth.password": "Password",
  "auth.signIn": "Login karein",
  "auth.signingIn": "Login ho raha hai…",
  "auth.forgotPassword": "Password bhool gaye?",
  "auth.backToSignIn": "Wapas sign in",
  "auth.resetDescription": "Apna email likhein; password badalne ka link bheja jayega.",
  "auth.sendReset": "Reset link bhejein",
  "auth.sendingReset": "Bheja ja raha hai…",
};

const english: TranslationMap = {
  "language.title": "Language & Localization",
  "language.description": "This changes the interface only for you. Farm data, names, and accounts are never changed.",
  "language.english": "English",
  "language.romanUrdu": "Roman Urdu",
  "language.saving": "Saving language…",
  "language.saved": "Your language preference has been saved.",
  "language.error": "Your language could not be saved. Please try again.",
  "language.loading": "Loading your saved language…",
  "language.loadError": "Your saved language could not be loaded. Select a language again to save it.",
  "nav.home": "Home",
  "nav.animals": "Animals",
  "nav.milk": "Milk",
  "nav.khata": "Customer ledger",
  "nav.galla": "Cash & accounts",
  "nav.expenses": "Expenses",
  "nav.inventory": "Inventory",
  "nav.breeding": "Breeding & AI",
  "nav.workers": "Workers",
  "nav.reports": "Reports",
  "nav.settings": "Settings",
  "nav.signOut": "Sign out",
  "nav.farmAccounts": "Farm accounts",
  "nav.loading": "Opening page…",
  "shell.bookkeeping": "Farm bookkeeping",
  "shell.demoWarning": "DEMO: this is not real data. Do not enter real information here.",
  "shell.closeDemoWarning": "Close demo warning",
  "settings.title": "Settings",
  "settings.subtitle": "Farm information",
  "settings.language": "Language & Localization",
  "settings.open": "Open settings",
  "settings.farm": "Farm",
  "settings.milk": "Milk shifts",
  "settings.breeding": "Breeding dates",
  "settings.accounts": "Accounts",
  "settings.month": "Close month",
  "settings.data": "Import / Backup / Export",
  "auth.checking": "Checking account…",
  "auth.signInDescription": "Sign in with your account to access the farm’s real data.",
  "auth.email": "Email",
  "auth.password": "Password",
  "auth.signIn": "Sign in",
  "auth.signingIn": "Signing in…",
  "auth.forgotPassword": "Forgot password?",
  "auth.backToSignIn": "Back to sign in",
  "auth.resetDescription": "Enter your email and we will send a password-reset link.",
  "auth.sendReset": "Send reset link",
  "auth.sendingReset": "Sending…",
};

const translations: Record<Locale, TranslationMap> = { english, "roman-urdu": romanUrdu };

export function t(locale: Locale, key: string, values: Record<string, string | number> = {}) {
  const template = translations[locale][key] ?? translations[DEFAULT_LOCALE][key] ?? key;
  return template.replace(/{{(\w+)}}/g, (_, name: string) => String(values[name] ?? `{{${name}}}`));
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && LOCALES.includes(value as Locale);
}
