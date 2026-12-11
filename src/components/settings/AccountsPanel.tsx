"use client";

import { useDeferredValue, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BackIcon, BankIcon, CalendarIcon, CashIcon, CheckIcon, ClockIcon, CoinsIcon, LockIcon, PauseIcon, PeopleIcon, PencilIcon, PlusIcon, SaveIcon, SearchIcon, WalletIcon, WarningIcon } from "@/components/icons";
import { DateFormatHint } from "@/components/DateFormatHint";
import { DateInput, SettingsSwitch } from "@/components/settings/controls";
import { InfoTip } from "@/components/settings/InfoTip";
import { createAccount, getAccountsPage, updateAccount, validateAccount, type FarmAccount, type FarmAccountPage } from "@/lib/accounts";
import { friendlyError } from "@/lib/errors";
import { rs } from "@/lib/format";
import { UI_TEXT } from "@/lib/text";
import { formatDay, todayPK } from "@/lib/dates";

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 outline-none focus:border-settings-accounts";
const ACCOUNT_PAGE_SIZE = 20;

function AccountCard({ account }: { account: FarmAccount }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(account.name);
  const [balance, setBalance] = useState(account.opening_balance === 0 ? "" : String(account.opening_balance));
  const [date, setDate] = useState(account.opening_date);
  const [isOwner, setIsOwner] = useState(account.is_owner);
  const [validation, setValidation] = useState("");
  const [saved, setSaved] = useState(false);
  const [activeFeedback, setActiveFeedback] = useState("");
  const [activeError, setActiveError] = useState("");
  const Icon = account.kind === "bank" ? BankIcon : account.kind === "person" ? PeopleIcon : CashIcon;
  const iconTone = account.kind === "bank" ? "text-settings-milk bg-settings-milk-soft" : account.kind === "person" ? "text-settings-breeding bg-settings-breeding-soft" : "text-settings-accounts bg-settings-accounts-soft";
  const mutation = useMutation({
    mutationFn: () => updateAccount(account.id, { name, opening_balance: Number(balance || 0), opening_date: date, active: account.active, is_owner: isOwner }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["settings-accounts"] });
      void client.invalidateQueries({ queryKey: ["accounts"] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
      setSaved(true); setEditing(false);
    },
  });
  const activeMutation = useMutation({
    mutationFn: (nextActive: boolean) => updateAccount(account.id, {
      name: account.name,
      opening_balance: Number(account.opening_balance),
      opening_date: account.opening_date,
      active: nextActive,
      is_owner: account.is_owner,
    }),
    onSuccess: (_result, nextActive) => {
      setActiveFeedback(nextActive ? "Account chalu ho gaya." : "Account band ho gaya.");
      setActiveError("");
      client.setQueriesData<FarmAccountPage>({ queryKey: ["settings-accounts"] }, (current) => current ? {
        ...current,
        accounts: current.accounts.map((item) => item.id === account.id ? { ...item, active: nextActive } : item),
      } : current);
      client.setQueryData<FarmAccount[]>(["accounts"], (current) => current?.map((item) => item.id === account.id ? { ...item, active: nextActive } : item));
      void client.invalidateQueries({ queryKey: ["settings-accounts"] });
      void client.invalidateQueries({ queryKey: ["accounts"] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
    },
    onError: (error) => {
      setActiveFeedback("");
      setActiveError(`Account ki haalat nahi badli: ${friendlyError(error)}`);
    },
  });
  const active = activeMutation.isPending ? activeMutation.variables ?? account.active : account.active;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidation("");
    const input = { name, opening_balance: Number(balance || 0), opening_date: date, active: account.active };
    const issue = validateAccount(input, account.is_farm_cash, account.kind, isOwner);
    if (issue) { setValidation(issue); return; }
    if (input.opening_balance !== Number(account.opening_balance) && !window.confirm(
      `Purana opening balance ${rs(account.opening_balance)} se naya ${rs(input.opening_balance)} ho jayega. Purane hisaab par asar padega. Kya aap save karna chahte hain?`,
    )) return;
    mutation.mutate();
  };

  return <article className="min-w-0 rounded-2xl border border-line bg-paper p-4 shadow-sm">
    <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${iconTone}`}><Icon width={23} height={23} /></span>
        <div className="min-w-0 flex-1"><h3 className="break-words font-display text-lg font-bold">{account.name}</h3>
          <p className="text-sm text-muted">{account.is_farm_cash ? "Farm galla" : account.kind === "bank" ? "Bank" : account.kind === "person" ? "Person" : "Cash"}</p>
          <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${account.active ? "bg-settings-accounts-soft text-settings-accounts" : "bg-ground text-muted"}`}>{account.active ? <CheckIcon width={14} height={14} /> : <PauseIcon width={14} height={14} />}{account.active ? "Chalu" : "Band"}</span>
            {account.is_owner && <span className="inline-flex items-center gap-1 rounded-full bg-settings-reminders-soft px-2.5 py-1 text-settings-reminders"><PeopleIcon width={14} height={14} />Maalik ka</span>}
            {account.is_farm_cash && <span className="inline-flex items-center gap-1 rounded-full bg-ground px-2.5 py-1 text-muted"><LockIcon width={14} height={14} />Hamesha chalu</span>}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 items-center justify-between gap-3 sm:justify-end">
        {account.is_farm_cash ? <div className="flex items-center gap-1"><span className="inline-flex min-h-11 items-center gap-2 rounded-full bg-settings-accounts-soft px-3 text-sm font-semibold text-settings-accounts"><LockIcon width={17} height={17} />Hamesha chalu</span><InfoTip label="Farm Galla">Farm Galla hamesha chalu rehta hai, is liye ise band nahi kar sakte.</InfoTip></div> : <div className="flex items-center gap-2"><span className="flex items-center gap-1 text-sm font-semibold">{activeMutation.isPending ? <ClockIcon width={15} height={15} /> : active ? <CheckIcon width={15} height={15} /> : <PauseIcon width={15} height={15} />}{activeMutation.isPending ? "Save ho raha hai…" : active ? "Chalu" : "Band"}</span><SettingsSwitch label={`${account.name} account chalu`} checked={active} disabled={activeMutation.isPending || mutation.isPending || editing} onChange={(next) => { setActiveError(""); setActiveFeedback(""); activeMutation.mutate(next); }} /></div>}
        <button type="button" aria-expanded={editing} disabled={activeMutation.isPending} onClick={() => { setEditing((value) => !value); setValidation(""); setSaved(false); activeMutation.reset(); setActiveFeedback(""); setActiveError(""); mutation.reset(); }}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-settings-accounts px-3 font-bold text-settings-accounts hover:bg-settings-accounts-soft">{editing ? "Band" : <><PencilIcon width={16} height={16} />Edit</>}</button>
      </div>
    </div>
    <p className="mt-4 flex min-h-12 items-center justify-between gap-2 rounded-xl bg-ground px-3 text-sm"><span className="flex items-center gap-2 text-muted"><CoinsIcon width={17} height={17} />Shuru ka balance</span><strong className="tnum">{rs(account.opening_balance)}</strong></p>
    <p className="mt-2 flex items-center gap-2 text-xs text-muted"><CalendarIcon width={15} height={15} />{formatDay(account.opening_date)}</p>
    {saved && <p role="status" className="mt-3 text-sm font-semibold text-settings-accounts">Account save ho gaya.</p>}
    {activeFeedback && <p role="status" className="mt-3 text-sm font-semibold text-settings-accounts">{activeFeedback}</p>}
    {activeError && <p role="alert" className="mt-3 text-sm text-udhaar">{activeError}</p>}
    {editing && <form onSubmit={submit} className="mt-4 grid gap-3 border-t border-line pt-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-semibold">Account ka naam<input required maxLength={100} disabled={mutation.isPending} value={name} onChange={(event) => setName(event.target.value)} className={field} /></label>
        <label className="text-sm font-semibold">{UI_TEXT.openingBalance} (Rs)<input type="number" inputMode="decimal" step="0.01" disabled={mutation.isPending} value={balance} onChange={(event) => setBalance(event.target.value)} placeholder="Khali = Rs 0" className={field} /></label>
        <label className="text-sm font-semibold">{UI_TEXT.openingDate}<DateInput id={`account-date-${account.id}`} label={UI_TEXT.openingDate} required max={todayPK()} disabled={mutation.isPending} value={date} onChange={setDate} /><DateFormatHint kind="date" /></label>
      </div>
      {account.kind === "person" && <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={isOwner} disabled={mutation.isPending} onChange={(event) => setIsOwner(event.target.checked)} />Yeh account farm ke malik ka hai</label>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <button disabled={mutation.isPending} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white disabled:opacity-50 sm:w-auto">{mutation.isPending ? <ClockIcon width={18} height={18} /> : <SaveIcon width={18} height={18} />}{mutation.isPending ? "Save ho raha hai…" : "Tabdeeli save karein"}</button>
      </div>
      {account.is_farm_cash && <p className="flex items-center gap-2 text-sm text-muted"><LockIcon width={16} height={16} />Farm galla band nahi ho sakta.</p>}
      {validation && <p role="alert" className="text-sm text-udhaar">{validation}</p>}
      {mutation.isError && <p role="alert" className="text-sm text-udhaar">Account save nahi hua: {friendlyError(mutation.error)}</p>}
      {mutation.isSuccess && <p role="status" className="text-sm text-berseem-deep">Account save ho gaya.</p>}
    </form>}
  </article>;
}

export function AccountsPanel() {
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"cash" | "bank" | "person">("bank");
  const [isOwner, setIsOwner] = useState(false);
  const [balance, setBalance] = useState("");
  const [date, setDate] = useState(() => todayPK());
  const [validation, setValidation] = useState("");
  const query = useQuery({
    queryKey: ["settings-accounts", page, deferredSearch],
    queryFn: ({ signal }) => getAccountsPage(page, ACCOUNT_PAGE_SIZE, deferredSearch, signal),
    retry: 1,
    retryDelay: 750,
  });
  const mutation = useMutation({
    mutationFn: () => createAccount({ name, kind, opening_balance: Number(balance || 0), opening_date: date, active: true, is_owner: isOwner }),
    onSuccess: () => {
      setName(""); setBalance(""); setIsOwner(false); setDrawerOpen(false); setValidation(""); setPage(0);
      void client.invalidateQueries({ queryKey: ["settings-accounts"] });
      void client.invalidateQueries({ queryKey: ["accounts"] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setValidation("");
    const input = { name, opening_balance: Number(balance || 0), opening_date: date, active: true };
    const issue = validateAccount(input, false, kind, isOwner);
    if (issue) { setValidation(issue); return; }
    mutation.mutate();
  };
  const pageCount = Math.max(1, Math.ceil((query.data?.count ?? 0) / ACCOUNT_PAGE_SIZE));

  return <section className="grid min-w-0 gap-4">
    <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-settings-accounts-soft bg-settings-accounts-soft/50 p-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 flex-1"><p className="font-semibold">Khata accounts</p><p className="text-sm text-muted">Cash, bank, person</p></div>
      <button type="button" onClick={() => { setValidation(""); mutation.reset(); setDrawerOpen(true); }} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white sm:w-auto"><PlusIcon />Naya account</button>
    </div>
    <div className="grid gap-2 sm:grid-cols-3" aria-label="Account ki qismein">{[[CashIcon, "Cash", "Galla ya naqad"], [BankIcon, "Bank", "Bank ya wallet"], [PeopleIcon, "Person", "Kisi shakhs ke paas"]].map(([TypeIcon, title, description]) => { const Icon = TypeIcon as typeof CashIcon; return <div key={title as string} className="flex min-h-16 items-center gap-3 rounded-xl border border-line bg-paper p-3"><Icon className="shrink-0 text-settings-accounts" /><span><strong className="block">{title as string}</strong><span className="text-xs text-muted">{description as string}</span></span></div>; })}</div>
    <label className="block min-w-0 max-w-xl font-semibold"><span className="flex items-center gap-2"><SearchIcon width={17} height={17} className="text-settings-accounts" />Account dhoondein</span><input type="search" maxLength={80} value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Naam se dhoondein" className={field} /></label>
    {query.isPending && <div role="status" aria-label="Accounts load ho rahe hain" className="grid gap-3 xl:grid-cols-2">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-36 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none" />)}</div>}
    {query.isError && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-udhaar bg-udhaar-soft p-4 text-udhaar"><WarningIcon className="shrink-0" /><div className="flex-1"><p className="font-bold">Account list nahi khuli</p><p className="text-sm">{friendlyError(query.error)}</p><button type="button" onClick={() => void query.refetch()} className="mt-2 min-h-11 rounded-xl border border-udhaar bg-paper px-3 font-semibold">Dobara koshish</button></div></div>}
    {query.data && !query.data.count && <div className="grid justify-items-center gap-2 rounded-2xl border border-dashed border-line bg-paper p-6 text-center"><span className="grid size-16 place-items-center rounded-full bg-settings-accounts-soft text-settings-accounts"><WalletIcon width={30} height={30} /></span><p className="font-semibold">Koi account nahi mila</p><p className="text-sm text-muted">Naya account banayein ya search badlein.</p><button type="button" onClick={() => setDrawerOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white"><PlusIcon />Naya account</button></div>}
    {query.data && query.data.accounts.length > 0 && <>
      <p className="flex items-center gap-2 text-sm font-semibold text-settings-accounts"><CheckIcon width={17} height={17} />{query.data.count} {query.data.count === 1 ? "account" : "accounts"}</p>
      <div data-testid="settings-account-grid" className="grid min-w-0 gap-3 xl:grid-cols-2">{query.data.accounts.map((account) => <AccountCard key={account.id} account={account} />)}</div>
      {pageCount > 1 && <nav aria-label="Account pages" className="flex items-center justify-between gap-3">
        <button type="button" disabled={page === 0 || query.isFetching} onClick={() => setPage((value) => Math.max(0, value - 1))} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 font-semibold disabled:opacity-50"><BackIcon width={17} height={17} />Pichlay account</button>
        <span className="text-sm text-muted">Safha {page + 1} / {pageCount}</span>
        <button type="button" disabled={page + 1 >= pageCount || query.isFetching} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 font-semibold disabled:opacity-50"><BackIcon width={17} height={17} className="rotate-180" />Agla account</button>
      </nav>}
    </>}

    {drawerOpen && <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !mutation.isPending) setDrawerOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="new-account-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-paper p-5 shadow-xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3"><div><h2 id="new-account-title" className="font-display text-xl font-bold">Naya account</h2><p className="text-sm text-muted">Naya cash, bank ya person account banayein.</p></div><button type="button" disabled={mutation.isPending} aria-label="Naya account band karein" onClick={() => setDrawerOpen(false)} className="min-h-11 min-w-11 rounded-xl border border-line text-xl">×</button></div>
        <form onSubmit={submit} className="mt-4 grid gap-3">
          <label className="font-semibold">Account ka naam<input required maxLength={100} disabled={mutation.isPending} value={name} onChange={(event) => setName(event.target.value)} className={field} /></label>
          <label className="font-semibold">Qism<select disabled={mutation.isPending} value={kind} onChange={(event) => { const next = event.target.value as typeof kind; setKind(next); if (next !== "person") setIsOwner(false); }} className={field}><option value="cash">Cash</option><option value="bank">Bank</option><option value="person">Person</option></select></label>
          <label className="font-semibold">{UI_TEXT.openingBalance} (Rs)<input type="number" inputMode="decimal" step="0.01" disabled={mutation.isPending} value={balance} onChange={(event) => setBalance(event.target.value)} placeholder="Khali = Rs 0" className={field} /></label>
          <label className="font-semibold">{UI_TEXT.openingDate}<DateInput id="new-account-date" label={UI_TEXT.openingDate} required max={todayPK()} disabled={mutation.isPending} value={date} onChange={setDate} /><DateFormatHint kind="date" /></label>
          {kind === "person" && <div><label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" checked={isOwner} disabled={mutation.isPending} onChange={(event) => setIsOwner(event.target.checked)} />Yeh account farm ke malik ka hai</label><p className="text-xs text-muted">Sirf nishan lagay huay Person account owner deposit aur withdrawal mein shamil honge.</p></div>}
          {validation && <p role="alert" className="text-sm text-udhaar">{validation}</p>}
          {mutation.isError && <p role="alert" className="text-sm text-udhaar">Account shamil nahi hua: {friendlyError(mutation.error)}</p>}
          <button disabled={mutation.isPending} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white disabled:opacity-50">{mutation.isPending ? <ClockIcon width={18} height={18} /> : <PlusIcon width={18} height={18} />}{mutation.isPending ? "Account save ho raha hai…" : "Account shamil karein"}</button>
        </form>
      </section>
    </div>}
  </section>;
}
