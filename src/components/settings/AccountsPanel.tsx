"use client";

import {
  useDeferredValue,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BackIcon,
  BankIcon,
  CalendarIcon,
  CashIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  CoinsIcon,
  GridIcon,
  LockIcon,
  MoreVerticalIcon,
  PauseIcon,
  PeopleIcon,
  PencilIcon,
  PlusIcon,
  SaveIcon,
  SearchIcon,
  WalletIcon,
  WarningIcon,
  ListIcon,
} from "@/components/icons";
import { DateFormatHint } from "@/components/DateFormatHint";
import { DateInput, SettingsSwitch } from "@/components/settings/controls";
import { InfoTip } from "@/components/settings/InfoTip";
import { SettingsSelect } from "@/components/settings/SettingsSelect";
import {
  createAccount,
  getAccountCounts,
  getAccountOpeningBalanceTotal,
  getAccountsPage,
  updateAccount,
  validateAccount,
  type AccountCounts,
  type AccountKindFilter,
  type FarmAccount,
  type FarmAccountPage,
} from "@/lib/accounts";
import { getAccountBalanceOn } from "@/lib/galla";
import { friendlyError } from "@/lib/errors";
import { rs } from "@/lib/format";
import { UI_TEXT } from "@/lib/text";
import { formatDay, todayPK } from "@/lib/dates";

const field =
  "mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 outline-none focus:border-settings-accounts";
const ACCOUNT_PAGE_SIZE = 20;
const ACCOUNT_VIEW_EVENT = "farm-settings-account-view";
let accountViewFallback: "list" | "grid" = "list";

function subscribeAccountView(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(ACCOUNT_VIEW_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(ACCOUNT_VIEW_EVENT, onChange);
  };
}

function getAccountView(): "list" | "grid" {
  try {
    const remembered = window.localStorage.getItem(
      "farm-settings-accounts-view",
    );
    if (remembered === "grid" || remembered === "list")
      accountViewFallback = remembered;
    return accountViewFallback;
  } catch {
    return accountViewFallback;
  }
}

function AccountCard({
  account,
  viewMode,
}: {
  account: FarmAccount;
  viewMode: "list" | "grid";
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(account.name);
  const [balance, setBalance] = useState(
    account.opening_balance === 0 ? "" : String(account.opening_balance),
  );
  const [date, setDate] = useState(account.opening_date);
  const [isOwner, setIsOwner] = useState(account.is_owner);
  const [validation, setValidation] = useState("");
  const [saved, setSaved] = useState(false);
  const [activeFeedback, setActiveFeedback] = useState("");
  const [activeError, setActiveError] = useState("");
  const [checkingBalance, setCheckingBalance] = useState(false);
  const Icon =
    account.kind === "bank"
      ? BankIcon
      : account.kind === "person"
        ? PeopleIcon
        : CashIcon;
  const iconTone =
    account.kind === "bank"
      ? "text-settings-milk bg-settings-milk-soft"
      : account.kind === "person"
        ? "text-settings-breeding bg-settings-breeding-soft"
        : "text-settings-accounts bg-settings-accounts-soft";
  const mutation = useMutation({
    mutationFn: () =>
      updateAccount(account.id, {
        name,
        opening_balance: Number(balance || 0),
        opening_date: date,
        active: account.active,
        is_owner: isOwner,
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["settings-accounts"] });
      void client.invalidateQueries({ queryKey: ["settings-account-counts"] });
      void client.invalidateQueries({
        queryKey: ["settings-account-opening-balance-total"],
      });
      void client.invalidateQueries({ queryKey: ["accounts"] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
      setSaved(true);
      setEditing(false);
    },
  });
  const activeMutation = useMutation({
    mutationFn: (nextActive: boolean) =>
      updateAccount(account.id, {
        name: account.name,
        opening_balance: Number(account.opening_balance),
        opening_date: account.opening_date,
        active: nextActive,
        is_owner: account.is_owner,
      }),
    onSuccess: (_result, nextActive) => {
      setActiveFeedback(
        nextActive ? "Account chalu ho gaya." : "Account band ho gaya.",
      );
      setActiveError("");
      client.setQueriesData<FarmAccountPage>(
        { queryKey: ["settings-accounts"] },
        (current) =>
          current
            ? {
                ...current,
                accounts: current.accounts.map((item) =>
                  item.id === account.id
                    ? { ...item, active: nextActive }
                    : item,
                ),
              }
            : current,
      );
      client.setQueryData<FarmAccount[]>(["accounts"], (current) =>
        current?.map((item) =>
          item.id === account.id ? { ...item, active: nextActive } : item,
        ),
      );
      void client.invalidateQueries({ queryKey: ["settings-accounts"] });
      void client.invalidateQueries({ queryKey: ["settings-account-counts"] });
      void client.invalidateQueries({ queryKey: ["accounts"] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
    },
    onError: (error) => {
      setActiveFeedback("");
      setActiveError(`Account ki haalat nahi badli: ${friendlyError(error)}`);
    },
  });
  // Keep the committed value in the switch until the database write succeeds.
  // This makes a reload immediately after the visual change safe instead of
  // showing a pending value that was not persisted yet.
  const active = account.active;
  const changeActive = (next: boolean) => {
    if (next) {
      activeMutation.mutate(true);
      return;
    }
    if (checkingBalance || activeMutation.isPending) return;
    setCheckingBalance(true);
    setActiveError("");
    setActiveFeedback("");
    void getAccountBalanceOn(account.id, todayPK())
      .then((currentBalance) => {
        if (
          currentBalance !== null &&
          Math.abs(currentBalance) >= 0.005 &&
          !window.confirm(
            `Is account ka haal ka balance ${rs(currentBalance)} hai. Band karne ke baad nayi entries nahi ho sakengi. Kya account band karein?`,
          )
        )
          return;
        activeMutation.mutate(false);
      })
      .catch((cause) =>
        setActiveError(
          `Balance check nahi hua, account chalu hi rahega: ${friendlyError(cause)}`,
        ),
      )
      .finally(() => setCheckingBalance(false));
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidation("");
    const input = {
      name,
      opening_balance: Number(balance || 0),
      opening_date: date,
      active: account.active,
    };
    const issue = validateAccount(
      input,
      account.is_farm_cash,
      account.kind,
      isOwner,
    );
    if (issue) {
      setValidation(issue);
      return;
    }
    if (
      input.opening_balance !== Number(account.opening_balance) &&
      !window.confirm(
        `Purana opening balance ${rs(account.opening_balance)} se naya ${rs(input.opening_balance)} ho jayega. Purane hisaab par asar padega. Kya aap save karna chahte hain?`,
      )
    )
      return;
    mutation.mutate();
  };

  const kindText = account.is_farm_cash
    ? "Cash"
    : account.kind === "bank"
      ? "Bank"
      : account.kind === "person"
        ? "Person"
        : "Cash";
  return (
    <article
      role="row"
      data-testid={`account-row-${account.id}`}
      className={`settings-account-row min-w-0 border-b border-line transition-colors hover:bg-settings-accounts-soft/20 ${viewMode === "grid" ? "settings-account-row--grid" : ""}`}
    >
      <div
        role="cell"
        data-column="Account"
        className="settings-account-cell settings-account-name min-w-0 p-3"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`grid size-11 shrink-0 place-items-center rounded-xl ${iconTone}`}
          >
            <Icon width={21} height={21} />
          </span>
          <span className="min-w-0 flex-1">
            <h3
              title={account.name}
              className="truncate whitespace-nowrap font-display font-bold"
            >
              {account.name}
            </h3>
            <span className="flex items-center gap-1 text-xs text-muted">
              <CalendarIcon width={13} height={13} />
              {formatDay(account.opening_date)} se
            </span>
          </span>
        </div>
        {account.is_owner && (
          <span className="ml-14 mt-1 inline-flex items-center gap-1 rounded-full bg-settings-reminders-soft px-2 py-0.5 text-[11px] font-semibold text-settings-reminders">
            <PeopleIcon width={13} height={13} />
            Maalik ka
          </span>
        )}
      </div>
      <div role="cell" data-column="Qism" className="settings-account-cell p-3">
        <span
          className={`inline-flex min-h-8 items-center rounded-full px-3 text-sm font-semibold ${account.kind === "bank" ? "bg-settings-milk-soft text-settings-milk" : account.kind === "person" ? "bg-settings-breeding-soft text-settings-breeding" : "bg-settings-accounts-soft text-settings-accounts"}`}
        >
          {kindText}
        </span>
      </div>
      <div
        role="cell"
        data-column="Shuru balance"
        className="settings-account-cell p-3 text-right"
      >
        <strong className="tnum whitespace-nowrap">
          {rs(account.opening_balance)}
        </strong>
      </div>
      <div
        role="cell"
        data-column="Status"
        className="settings-account-cell flex min-w-0 items-center gap-2 p-3"
      >
        {account.is_farm_cash ? (
          <>
            <span className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-full bg-settings-accounts-soft px-3 text-sm font-semibold text-settings-accounts">
              <LockIcon width={16} height={16} />
              Hamesha chalu
            </span>
            <InfoTip label="Farm Galla">
              Farm Galla hamesha chalu rehta hai, is liye ise band nahi kar
              sakte.
            </InfoTip>
          </>
        ) : (
          <>
            <span
              className={`min-w-10 text-sm font-semibold ${active ? "text-settings-accounts" : "text-muted"}`}
            >
              {checkingBalance || activeMutation.isPending
                ? "Save ho raha hai…"
                : active
                  ? "Chalu"
                  : "Band"}
            </span>
            <SettingsSwitch
              label={`${account.name} account chalu`}
              checked={active}
              disabled={
                checkingBalance ||
                activeMutation.isPending ||
                mutation.isPending ||
                editing
              }
              onChange={changeActive}
            />
          </>
        )}
      </div>
      <div
        role="cell"
        data-column="Actions"
        className="settings-account-cell flex justify-end p-2"
      >
        <details className="group relative">
          <summary
            aria-label={`${account.name} actions`}
            title="Mazeed actions"
            className="grid size-11 cursor-pointer list-none place-items-center rounded-xl text-muted hover:bg-ground focus-visible:ring-2 focus-visible:ring-haldi"
          >
            <MoreVerticalIcon width={19} height={19} />
          </summary>
          <div className="absolute right-0 top-full z-30 mt-1 grid min-w-52 gap-1 rounded-xl border border-line bg-paper p-1.5 shadow-xl">
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                setEditing(true);
                setValidation("");
                setSaved(false);
                activeMutation.reset();
                setActiveFeedback("");
                setActiveError("");
                mutation.reset();
              }}
              className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold hover:bg-ground"
            >
              <PencilIcon width={16} height={16} />
              Edit account
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                setBalance(
                  account.opening_balance === 0
                    ? ""
                    : String(account.opening_balance),
                );
                setEditing(true);
                setValidation("");
                setSaved(false);
                mutation.reset();
              }}
              className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold hover:bg-ground"
            >
              <CoinsIcon width={16} height={16} />
              Shuru balance badlein
            </button>
          </div>
        </details>
      </div>
      {(saved || activeFeedback || activeError) && (
        <div
          role="cell"
          className="settings-account-feedback col-span-full px-3 pb-3"
        >
          {saved && (
            <p
              role="status"
              className="text-sm font-semibold text-settings-accounts"
            >
              Account save ho gaya.
            </p>
          )}
          {activeFeedback && (
            <p
              role="status"
              className="text-sm font-semibold text-settings-accounts"
            >
              {activeFeedback}
            </p>
          )}
          {activeError && (
            <p role="alert" className="text-sm text-udhaar">
              {activeError}
            </p>
          )}
        </div>
      )}
      {editing && (
        <div
          role="cell"
          className="settings-account-editor col-span-full p-3 pt-0"
        >
          <form
            onSubmit={submit}
            className="grid gap-3 border-t border-line pt-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm font-semibold">
                Account ka naam
                <input
                  required
                  maxLength={100}
                  disabled={mutation.isPending}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={field}
                />
              </label>
              <label className="text-sm font-semibold">
                {UI_TEXT.openingBalance} (Rs)
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  disabled={mutation.isPending}
                  value={balance}
                  onChange={(event) => setBalance(event.target.value)}
                  placeholder="Khali = Rs 0"
                  className={field}
                />
              </label>
              <div className="text-sm font-semibold">
                <div className="flex min-h-11 items-center justify-between gap-2">
                  <label htmlFor={`account-date-${account.id}`}>
                    {UI_TEXT.openingDate}
                  </label>
                  <DateFormatHint kind="date" />
                </div>
                <DateInput
                  id={`account-date-${account.id}`}
                  label={UI_TEXT.openingDate}
                  required
                  max={todayPK()}
                  disabled={mutation.isPending}
                  value={date}
                  onChange={setDate}
                />
              </div>
            </div>
            {account.kind === "person" && (
              <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={isOwner}
                  disabled={mutation.isPending}
                  onChange={(event) => setIsOwner(event.target.checked)}
                />
                Yeh account farm ke malik ka hai
              </label>
            )}
            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => {
                  setEditing(false);
                  setValidation("");
                  mutation.reset();
                }}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 font-semibold"
              >
                Radd karein
              </button>
              <button
                disabled={mutation.isPending}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white disabled:opacity-50 sm:w-auto"
              >
                {mutation.isPending ? (
                  <ClockIcon width={18} height={18} />
                ) : (
                  <SaveIcon width={18} height={18} />
                )}
                {mutation.isPending
                  ? "Save ho raha hai…"
                  : "Tabdeeli save karein"}
              </button>
            </div>
            {account.is_farm_cash && (
              <p className="flex items-center gap-2 text-sm text-muted">
                <LockIcon width={16} height={16} />
                Farm galla band nahi ho sakta.
              </p>
            )}
            {validation && (
              <p role="alert" className="text-sm text-udhaar">
                {validation}
              </p>
            )}
            {mutation.isError && (
              <p role="alert" className="text-sm text-udhaar">
                Account save nahi hua: {friendlyError(mutation.error)}
              </p>
            )}
            {mutation.isSuccess && (
              <p role="status" className="text-sm text-berseem-deep">
                Account save ho gaya.
              </p>
            )}
          </form>
        </div>
      )}
    </article>
  );
}

export function AccountsPanel() {
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [filter, setFilter] = useState<AccountKindFilter>("all");
  const viewMode = useSyncExternalStore<"list" | "grid">(
    subscribeAccountView,
    getAccountView,
    () => "list",
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"cash" | "bank" | "person">("bank");
  const [isOwner, setIsOwner] = useState(false);
  const [balance, setBalance] = useState("");
  const [date, setDate] = useState(() => todayPK());
  const [validation, setValidation] = useState("");
  const query = useQuery({
    queryKey: ["settings-accounts", page, deferredSearch, filter],
    queryFn: ({ signal }) =>
      getAccountsPage(page, ACCOUNT_PAGE_SIZE, deferredSearch, signal, filter),
    retry: 1,
    retryDelay: 750,
  });
  const counts = useQuery({
    queryKey: ["settings-account-counts", deferredSearch],
    queryFn: ({ signal }) => getAccountCounts(deferredSearch, signal),
    retry: 1,
    retryDelay: 750,
  });
  const openingBalanceTotal = useQuery({
    queryKey: ["settings-account-opening-balance-total"],
    queryFn: ({ signal }) => getAccountOpeningBalanceTotal(signal),
    retry: 1,
    retryDelay: 750,
  });
  const mutation = useMutation({
    mutationFn: () =>
      createAccount({
        name,
        kind,
        opening_balance: Number(balance || 0),
        opening_date: date,
        active: true,
        is_owner: isOwner,
      }),
    onSuccess: () => {
      setName("");
      setBalance("");
      setIsOwner(false);
      setDrawerOpen(false);
      setValidation("");
      setPage(0);
      void client.invalidateQueries({ queryKey: ["settings-accounts"] });
      void client.invalidateQueries({
        queryKey: ["settings-account-opening-balance-total"],
      });
      void client.invalidateQueries({ queryKey: ["accounts"] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidation("");
    const input = {
      name,
      opening_balance: Number(balance || 0),
      opening_date: date,
      active: true,
    };
    const issue = validateAccount(input, false, kind, isOwner);
    if (issue) {
      setValidation(issue);
      return;
    }
    mutation.mutate();
  };
  const pageCount = Math.max(
    1,
    Math.ceil((query.data?.count ?? 0) / ACCOUNT_PAGE_SIZE),
  );
  const filterTabs: Array<{
    id: AccountKindFilter;
    label: string;
    count: keyof AccountCounts;
    Icon?: typeof CashIcon;
  }> = [
    { id: "all", label: "Sab", count: "all" },
    { id: "cash", label: "Cash", count: "cash", Icon: CashIcon },
    { id: "bank", label: "Bank", count: "bank", Icon: BankIcon },
    { id: "person", label: "Person", count: "person", Icon: PeopleIcon },
  ];
  const setView = (next: "list" | "grid") => {
    accountViewFallback = next;
    try {
      window.localStorage.setItem("farm-settings-accounts-view", next);
    } catch {
      /* The view still changes for this visit. */
    }
    window.dispatchEvent(new Event(ACCOUNT_VIEW_EVENT));
  };

  return (
    <section className="settings-accounts-panel grid min-w-0 gap-4">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold">Accounts</h3>
          <p className="text-sm text-muted">Galla, bank aur logon ke khatay</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setValidation("");
            mutation.reset();
            setDrawerOpen(true);
          }}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-berseem-deep px-5 font-bold text-white shadow-sm transition-transform hover:bg-berseem active:translate-y-px sm:w-auto"
        >
          <PlusIcon />
          Naya account
        </button>
      </header>
      <div
        className="settings-account-summary grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Account summary"
      >
        {[
          [
            "Kul accounts",
            counts.data?.all,
            WalletIcon,
            "text-settings-accounts",
          ],
          ["Chalu", counts.data?.active, CheckIcon, "text-berseem"],
          ["Band", counts.data?.inactive, PauseIcon, "text-muted"],
          [
            "Shuru balance",
            openingBalanceTotal.data,
            CoinsIcon,
            "text-settings-milk",
          ],
        ].map(([label, value, Component, tone]) => {
          const Icon = Component as typeof WalletIcon;
          const isBalance = label === "Shuru balance";
          return (
            <article
              key={label as string}
              className="settings-card flex min-h-20 min-w-0 items-center gap-3 p-3"
            >
              <span
                className={`grid size-10 shrink-0 place-items-center rounded-xl bg-ground ${tone as string}`}
              >
                <Icon width={20} height={20} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-muted">
                  {label as string}
                </span>
                <strong className="block truncate font-display text-xl tabular-nums">
                  {typeof value === "number"
                    ? isBalance
                      ? rs(value)
                      : value
                    : "—"}
                </strong>
                {isBalance && openingBalanceTotal.isError && (
                  <span className="mt-1 flex items-center gap-2 text-xs text-udhaar">
                    <span>Load nahi hua</span>
                    <button
                      type="button"
                      onClick={() => void openingBalanceTotal.refetch()}
                      className="underline underline-offset-2"
                    >
                      Dobara
                    </button>
                  </span>
                )}
              </span>
            </article>
          );
        })}
      </div>
      <div className="settings-account-toolbar flex min-w-0 flex-col gap-3 xl:flex-row xl:items-center">
        <div
          role="group"
          aria-label="Account filter"
          className="flex min-w-0 flex-wrap gap-1 rounded-xl bg-ground p-1"
        >
          {filterTabs.map(({ id, label, count, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => {
                setFilter(id);
                setPage(0);
              }}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors ${filter === id ? "bg-paper text-ink shadow-sm" : "text-muted hover:bg-white/60"}`}
            >
              {Icon && <Icon width={17} height={17} />}
              {label}
              <span className="rounded-full bg-ground px-2 py-0.5 text-xs tabular-nums">
                {counts.isPending ? "…" : (counts.data?.[count] ?? "—")}
              </span>
            </button>
          ))}
        </div>
        <label className="settings-account-search block min-w-0 flex-1 font-semibold xl:min-w-64">
          <span className="sr-only">Account dhoondein</span>
          <span className="relative block">
            <SearchIcon
              width={18}
              height={18}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="search"
              aria-label="Account dhoondein"
              maxLength={80}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
              placeholder="Naam se dhoondein"
              className={`${field} pl-10`}
            />
          </span>
        </label>
        <div
          role="group"
          aria-label="Account view"
          className="flex shrink-0 gap-1 rounded-xl bg-ground p-1"
        >
          <button
            type="button"
            aria-label="List view"
            aria-pressed={viewMode === "list"}
            onClick={() => setView("list")}
            className={`grid min-h-11 min-w-11 place-items-center rounded-lg ${viewMode === "list" ? "bg-paper shadow-sm" : "text-muted"}`}
          >
            <ListIcon />
          </button>
          <button
            type="button"
            aria-label="Grid view"
            aria-pressed={viewMode === "grid"}
            onClick={() => setView("grid")}
            className={`grid min-h-11 min-w-11 place-items-center rounded-lg ${viewMode === "grid" ? "bg-paper shadow-sm" : "text-muted"}`}
          >
            <GridIcon />
          </button>
        </div>
      </div>
      {query.isPending && (
        <div
          role="status"
          aria-label="Accounts load ho rahe hain"
          className="grid gap-3 xl:grid-cols-2"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="h-36 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none"
            />
          ))}
        </div>
      )}
      {query.isError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-udhaar bg-udhaar-soft p-4 text-udhaar"
        >
          <WarningIcon className="shrink-0" />
          <div className="flex-1">
            <p className="font-bold">Account list nahi khuli</p>
            <p className="text-sm">{friendlyError(query.error)}</p>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="mt-2 min-h-11 rounded-xl border border-udhaar bg-paper px-3 font-semibold"
            >
              Dobara koshish
            </button>
          </div>
        </div>
      )}
      {query.data && !query.data.count && (
        <div className="grid justify-items-center gap-2 rounded-2xl border border-dashed border-line bg-paper p-6 text-center">
          <span className="grid size-16 place-items-center rounded-full bg-settings-accounts-soft text-settings-accounts">
            <WalletIcon width={30} height={30} />
          </span>
          <p className="font-semibold">Koi account nahi mila</p>
          <p className="text-sm text-muted">
            Naya account banayein ya search badlein.
          </p>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white"
          >
            <PlusIcon />
            Naya account
          </button>
        </div>
      )}
      {counts.isError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-udhaar bg-udhaar-soft p-3 text-sm text-udhaar"
        >
          <WarningIcon width={17} height={17} />
          <span className="flex-1">
            Account counts load nahi huay: {friendlyError(counts.error)}
          </span>
          <button
            type="button"
            onClick={() => void counts.refetch()}
            className="min-h-11 rounded-lg border border-udhaar bg-paper px-3 font-semibold"
          >
            Dobara koshish
          </button>
        </div>
      )}
      {query.data && query.data.accounts.length > 0 && (
        <>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-settings-accounts">
            <CheckIcon width={17} height={17} />
            {query.data.count} {query.data.count === 1 ? "account" : "accounts"}
          </p>
          <div
            data-testid="settings-account-grid"
            data-view={viewMode}
            role="table"
            aria-label="Farm accounts"
            className={`settings-account-table min-w-0 overflow-hidden rounded-2xl border border-line bg-paper ${viewMode === "grid" ? "settings-account-table--grid" : ""}`}
          >
            <div
              role="rowgroup"
              className="settings-account-table__head bg-ground text-xs font-bold uppercase tracking-wide text-muted"
            >
              <div role="row" className="settings-account-row">
                <span role="columnheader" className="p-3">
                  Account
                </span>
                <span role="columnheader" className="p-3">
                  Qism
                </span>
                <span role="columnheader" className="p-3 text-right">
                  Shuru balance
                </span>
                <span role="columnheader" className="p-3">
                  Status
                </span>
                <span
                  role="columnheader"
                  aria-label="Actions"
                  className="p-3 text-right"
                >
                  <span className="sr-only">Actions</span>
                </span>
              </div>
            </div>
            <div role="rowgroup">
              {query.data.accounts.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  viewMode={viewMode}
                />
              ))}
            </div>
          </div>
          {pageCount > 1 && (
            <nav
              aria-label="Account pages"
              className="flex items-center justify-between gap-3"
            >
              <button
                type="button"
                disabled={page === 0 || query.isFetching}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 font-semibold disabled:opacity-50"
              >
                <BackIcon width={17} height={17} />
                Pichlay account
              </button>
              <span className="text-sm text-muted">
                Safha {page + 1} / {pageCount}
              </span>
              <button
                type="button"
                disabled={page + 1 >= pageCount || query.isFetching}
                onClick={() =>
                  setPage((value) => Math.min(pageCount - 1, value + 1))
                }
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 font-semibold disabled:opacity-50"
              >
                <BackIcon width={17} height={17} className="rotate-180" />
                Agla account
              </button>
            </nav>
          )}
        </>
      )}

      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !mutation.isPending)
              setDrawerOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-account-title"
            className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-paper p-5 shadow-xl sm:rounded-3xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="new-account-title"
                  className="font-display text-xl font-bold"
                >
                  Naya account
                </h2>
                <p className="text-sm text-muted">
                  Naya cash, bank ya person account banayein.
                </p>
              </div>
              <button
                type="button"
                disabled={mutation.isPending}
                aria-label="Naya account band karein"
                onClick={() => setDrawerOpen(false)}
                className="grid min-h-11 min-w-11 place-items-center rounded-xl border border-line"
              >
                <CloseIcon />
              </button>
            </div>
            <form onSubmit={submit} className="mt-4 grid gap-3">
              <label className="font-semibold">
                Account ka naam
                <input
                  required
                  maxLength={100}
                  disabled={mutation.isPending}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={field}
                />
              </label>
              <div className="min-w-0 font-semibold">
                <span className="mb-1 block">Qism</span>
                <SettingsSelect
                  label="Account qism"
                  disabled={mutation.isPending}
                  value={kind}
                  options={[
                    { value: "cash", label: "Cash" },
                    { value: "bank", label: "Bank" },
                    { value: "person", label: "Person" },
                  ]}
                  onChange={(value) => {
                    const next = value as typeof kind;
                    setKind(next);
                    if (next !== "person") setIsOwner(false);
                  }}
                />
              </div>
              <label className="font-semibold">
                {UI_TEXT.openingBalance} (Rs)
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  disabled={mutation.isPending}
                  value={balance}
                  onChange={(event) => setBalance(event.target.value)}
                  placeholder="Khali = Rs 0"
                  className={field}
                />
              </label>
              <div className="font-semibold">
                <div className="flex min-h-11 items-center justify-between gap-2">
                  <label htmlFor="new-account-date">
                    {UI_TEXT.openingDate}
                  </label>
                  <DateFormatHint kind="date" />
                </div>
                <DateInput
                  id="new-account-date"
                  label={UI_TEXT.openingDate}
                  required
                  max={todayPK()}
                  disabled={mutation.isPending}
                  value={date}
                  onChange={setDate}
                />
              </div>
              {kind === "person" && (
                <div>
                  <label className="flex min-h-11 items-center gap-3 font-semibold">
                    <input
                      type="checkbox"
                      checked={isOwner}
                      disabled={mutation.isPending}
                      onChange={(event) => setIsOwner(event.target.checked)}
                    />
                    Yeh account farm ke malik ka hai
                  </label>
                  <p className="text-xs text-muted">
                    Sirf nishan lagay huay Person account owner deposit aur
                    withdrawal mein shamil honge.
                  </p>
                </div>
              )}
              {validation && (
                <p role="alert" className="text-sm text-udhaar">
                  {validation}
                </p>
              )}
              {mutation.isError && (
                <p role="alert" className="text-sm text-udhaar">
                  Account shamil nahi hua: {friendlyError(mutation.error)}
                </p>
              )}
              <button
                disabled={mutation.isPending}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white disabled:opacity-50"
              >
                {mutation.isPending ? (
                  <ClockIcon width={18} height={18} />
                ) : (
                  <PlusIcon width={18} height={18} />
                )}
                {mutation.isPending
                  ? "Account save ho raha hai…"
                  : "Account shamil karein"}
              </button>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
