import { act, fireEvent, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AppShell from "@/components/AppShell";
import { LanguageProvider } from "@/components/LanguageProvider";
import { LOCALE_STORAGE_KEY } from "@/lib/i18n";
import { renderWithQuery } from "./utils";

const route = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/settings", () => ({ getSettings: vi.fn(() => Promise.resolve({ farm_name: "Test Farm" })) }));
vi.mock("@/components/SubscriptionNotice", () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeEach(() => {
  vi.useFakeTimers();
  route.pathname = "/";
  window.localStorage.removeItem("dairy-sidebar-width");
  window.localStorage.removeItem("animal-language");
});

afterEach(() => vi.useRealTimers());

it("shows a brief loader on refresh and while a main section changes", async () => {
  const view = renderWithQuery(<AppShell><h1>Home</h1></AppShell>);
  expect(screen.getByText("Page khul raha hai…")).toBeInTheDocument();

  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(screen.queryByText("Page khul raha hai…")).not.toBeInTheDocument();

  fireEvent.click(screen.getAllByRole("link", { name: "Animal" })[0]);
  expect(screen.getByText("Page khul raha hai…")).toBeInTheDocument();

  route.pathname = "/janwar";
  view.rerender(<AppShell><h1>Janwar</h1></AppShell>);
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(screen.queryByText("Page khul raha hai…")).not.toBeInTheDocument();
});

it("does not show the loader when opening a navigation item in a new tab", () => {
  renderWithQuery(<AppShell><h1>Home</h1></AppShell>);
  act(() => { vi.advanceTimersByTime(250); });
  expect(screen.queryByText("Page khul raha hai…")).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("link", { name: "Animal" })[0], { button: 0, ctrlKey: true });
  expect(screen.queryByText("Page khul raha hai…")).not.toBeInTheDocument();
});

it("shares sidebar width, resizing, and collapse state across every section", () => {
  route.pathname = "/";
  const view = renderWithQuery(<AppShell><h1>Home</h1></AppShell>);
  const content = view.container.querySelector("main > .mx-auto");
  const sidebar = view.container.querySelector("aside");
  expect(content).toHaveClass("max-w-[1536px]");
  expect(sidebar).toHaveStyle({ width: "288px" });

  route.pathname = "/janwar";
  view.rerender(<AppShell><h1>Janwar</h1></AppShell>);
  expect(content).toHaveClass("max-w-[1536px]");
  expect(sidebar).toHaveStyle({ width: "288px" });
  expect(screen.getAllByRole("separator", { name: "Sidebar ki chaudai badlein" })).toHaveLength(1);

  const resize = screen.getByRole("separator", { name: "Sidebar ki chaudai badlein" });
  fireEvent.keyDown(resize, { key: "ArrowRight" });
  expect(sidebar).toHaveStyle({ width: "304px" });

  for (const pathname of ["/", "/janwar", "/doodh", "/khata", "/galla", "/kharcha", "/reports/"]) {
    route.pathname = pathname;
    view.rerender(<AppShell><h1>{pathname}</h1></AppShell>);
    expect(sidebar).toHaveStyle({ width: "304px" });
  }

  route.pathname = "/inventory/";
  view.rerender(<AppShell><h1>Inventory</h1></AppShell>);
  expect(content).toHaveClass("max-w-none");
  expect(sidebar).toHaveStyle({ width: "304px" });
  expect(sidebar).toHaveClass("lg:bg-paper", "lg:border-line");
  expect(screen.getAllByRole("link", { current: "page" })[0]).toHaveClass("bg-berseem-soft", "text-berseem-deep");
  expect(screen.getByRole("separator", { name: "Sidebar ki chaudai badlein" })).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Menu chhupayein" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Menu chhupayein" }));
  expect(sidebar).toHaveStyle({ width: "64px" });
  expect(screen.getByRole("button", { name: "Menu dikhayein" })).toHaveAttribute("aria-expanded", "false");

  for (const pathname of ["/", "/janwar", "/doodh", "/khata", "/galla", "/kharcha", "/inventory", "/reports/"]) {
    route.pathname = pathname;
    view.rerender(<AppShell><h1>{pathname}</h1></AppShell>);
    expect(content).toHaveClass("max-w-none");
    expect(sidebar).toHaveStyle({ width: "64px" });
  }

  route.pathname = "/doodh/";
  view.rerender(<AppShell><h1>Doodh</h1></AppShell>);
  expect(content).toHaveClass("max-w-none");
  expect(sidebar).toHaveStyle({ width: "64px" });
  fireEvent.click(screen.getByRole("button", { name: "Menu dikhayein" }));
  expect(sidebar).toHaveStyle({ width: "304px" });
});

it("restores the saved sidebar width after a full reload", async () => {
  window.localStorage.setItem("dairy-sidebar-width", "380");
  const view = renderWithQuery(<AppShell><h1>Home</h1></AppShell>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(view.container.querySelector("aside")).toHaveStyle({ width: "380px" });
});

it("keeps the existing light sidebar theme on dashboard and module pages", () => {
  route.pathname = "/";
  const view = renderWithQuery(<AppShell><h1>Home</h1></AppShell>);
  const sidebar = view.container.querySelector("aside");
  expect(sidebar).toHaveClass("lg:bg-paper");
  expect(sidebar).not.toHaveClass("lg:bg-[#064b2b]");
  expect(screen.getAllByRole("link", { name: "Home" })[0]).toHaveClass("bg-berseem-soft", "text-berseem-deep");

  route.pathname = "/khata";
  view.rerender(<AppShell><h1>Khata</h1></AppShell>);
  expect(screen.getAllByRole("link", { name: "Khata" })[0]).toHaveClass("bg-berseem-soft", "text-berseem-deep");

  route.pathname = "/inventory/";
  view.rerender(<AppShell><h1>Inventory</h1></AppShell>);
  expect(sidebar).toHaveClass("lg:bg-paper", "lg:border-line");
  expect(screen.getAllByRole("link", { name: "Inventory" })[0]).toHaveClass("bg-berseem-soft", "text-berseem-deep");
});

it("uses the selected language for shared navigation", () => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, "english");
  renderWithQuery(<LanguageProvider><AppShell><h1>Home</h1></AppShell></LanguageProvider>);

  expect(screen.getAllByRole("link", { name: /^Milk$/ }).length).toBeGreaterThan(0);
  expect(screen.getAllByRole("link", { name: /^Workers$/ }).length).toBeGreaterThan(0);
});

it("keeps notification controls off module pages while retaining mobile settings access", () => {
  const view = renderWithQuery(<AppShell><h1>Module</h1></AppShell>);
  expect(screen.getByRole("link", { name: "Settings kholein" })).toHaveAttribute("href", "/settings/");
  for (const path of ["/janwar", "/doodh", "/khata", "/galla", "/kharcha", "/inventory", "/reports"]) {
    route.pathname = path;
    view.rerender(<AppShell><h1>Module</h1></AppShell>);
    expect(screen.queryByRole("button", { name: /notifications|yaad-dihaniyan/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Aaj ke kaam:/)).not.toBeInTheDocument();
  }
});

it("fits every mobile navigation destination without horizontal scrolling", () => {
  renderWithQuery(<AppShell><h1>Home</h1></AppShell>);
  const navigation = screen.getAllByRole("navigation", { name: "Main" }).at(-1);
  expect(navigation).toBeInTheDocument();
  expect(navigation).not.toHaveClass("overflow-x-auto");
  expect(navigation?.style.gridTemplateColumns).toMatch(/repeat\(9, minmax\(0(?:px)?, 1fr\)\)/);
  expect(navigation?.querySelectorAll("a")).toHaveLength(9);
  expect(navigation?.querySelector("a span.truncate")).toHaveClass("min-w-0", "max-w-full", "tracking-tight");
  expect(navigation?.querySelector('a[aria-label="Inventory"]')).not.toBeNull();
  expect(navigation?.querySelector('a[href="/reports/"]')).not.toBeNull();
});

it("lets staging users dismiss the demo data notice", () => {
  const previousEnvironment = process.env.NEXT_PUBLIC_APP_ENV;
  process.env.NEXT_PUBLIC_APP_ENV = "staging";
  try {
    renderWithQuery(<AppShell><h1>Home</h1></AppShell>);
    expect(screen.getByText(/DEMO: yeh asli data nahi/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Demo warning band karein" }));
    expect(screen.queryByText(/DEMO: yeh asli data nahi/)).not.toBeInTheDocument();
  } finally {
    if (previousEnvironment === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
    else process.env.NEXT_PUBLIC_APP_ENV = previousEnvironment;
  }
});
