import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { LanguageProvider, useLanguage } from "@/components/LanguageProvider";
import { LOCALE_STORAGE_KEY } from "@/lib/i18n";

function LanguageProbe() {
  const { locale, setLocale } = useLanguage();
  return (
    <>
      <span>{locale}</span>
      <button onClick={() => void setLocale("english")}>Use English</button>
    </>
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

it("loads the saved locale from local storage", () => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, "english");
  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);

  expect(screen.getByText("english")).toBeInTheDocument();
});

it("updates the locale and persists it when changed", () => {
  render(<LanguageProvider><LanguageProbe /></LanguageProvider>);

  fireEvent.click(screen.getByRole("button", { name: "Use English" }));

  expect(screen.getByText("english")).toBeInTheDocument();
  expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("english");
});
