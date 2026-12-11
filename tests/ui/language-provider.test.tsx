import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LanguageProvider, useLanguage } from "@/components/LanguageProvider";
import { LOCALE_STORAGE_KEY } from "@/lib/i18n";

function LanguageProbe() {
  const { locale, setLocale, translate } = useLanguage();
  return (
    <>
      <span>{locale}</span>
      <span>{translate("nav.milk")}</span>
      <button onClick={() => void setLocale("english")}>Use English</button>
    </>
  );
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_REQUIRE_AUTH", "false");
  window.localStorage.clear();
});

afterEach(() => vi.unstubAllEnvs());

it("loads the saved locale from local storage", () => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, "english");
  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);

  expect(screen.getByText("english")).toBeInTheDocument();
});

it("updates the locale and persists it when changed", () => {
  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);

  fireEvent.click(screen.getByRole("button", { name: "Use English" }));

  expect(screen.getByText("english")).toBeInTheDocument();
  expect(screen.getByText("Milk")).toBeInTheDocument();
  expect(document.documentElement.lang).toBe("en");
  expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("english");
});
