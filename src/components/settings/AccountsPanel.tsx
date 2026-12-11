"use client";

import { useDeferredValue, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BankIcon, CoinsIcon, PeopleIcon, WalletIcon } from "@/components/icons";
import { DateFormatHint } from "@/components/DateFormatHint";
import { SettingsSwitch } from "@/components/settings/controls";
import { createAccount, getAccountsPage, updateAccount, validateAccount, type FarmAccount, type FarmAccountPage } from "@/lib/accounts";
import { friendlyError } from "@/lib/errors";
import { rs } from "@/lib/format";
import { UI_TEXT } from "@/lib/text";
import { todayPK } from "@/lib/dates";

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
  const Icon = account.kind === "bank" ? BankIcon : account.kind === "person" ? PeopleIcon : CoinsIcon;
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
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-settings-accounts-soft text-settings-accounts"><Icon width={23} height={23} /></span>
        <div className="min-w-0 flex-1"><h3 className="break-words font-display text-lg font-bold">{account.name}</h3>
          <p className="text-sm text-muted">{account.is_farm_cash ? "Farm galla" : account.kind === "bank" ? "Bank account" : account.kind === "person" ? "Person account" : "Cash account"}</p>
          <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
            <span className={`rounded-full px-2.5 py-1 ${account.active ? "bg-settings-accounts-soft text-settings-accounts" : "bg-ground text-muted"}`}>{account.active ? "Chalu" : "Band"}</span>
            {account.is_owner && <span className="rounded-full bg-settings-reminders-soft px-2.5 py-1 text-settings-reminders">Maalik ka</span>}
            {account.is_farm_cash && <span className="rounded-full bg-ground px-2.5 py-1 text-muted">Hamesha chalu</span>}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 items-center justify-between gap-3 sm:justify-end">
        <div className="flex items-center gap-2"><span className="text-sm font-semibold">{activeMutation.isPending ? "Save ho raha hai…" : active ? "Chalu" : "Band"}</span><SettingsSwitch label={`${account.name} account chalu`} checked={active} disabled={account.is_farm_cash || activeMutation.isPending || mutation.isPending || editing} onChange={(next) => { setActiveError(""); setActiveFeedback(""); activeMutation.mutate(next); }} /></div>
        <button type="button" aria-expanded={editing} disabled={activeMutation.isPending} onClick={() => { setEditing((value) => !value); setValidation(""); setSaved(false); activeMutation.reset(); setActiveFeedback(""); setActiveError(""); mutation.reset(); }}
          className="min-h-11 shrink-0 rounded-xl border border-settings-accounts px-4 font-bold text-settings-accounts hover:bg-settings-accounts-soft">{editing ? "Band karein" : "Badlein"}</button>
      </div>
    </div>
    <dl className="mt-4 grid min-w-0 grid-cols-2 gap-3 rounded-xl bg-ground p-3 text-sm sm:grid-cols-3">
      <div><dt className="text-muted">Shuruati raqam</dt><dd className="font-bold">{rs(account.opening_balance)}</dd></div>
      <div><dt className="text-muted">Shuru hone ki tareekh</dt><dd className="font-bold">{account.opening_date}</dd></div>
      <div className="col-span-2 sm:col-span-1"><dt className="text-muted">Qism</dt><dd className="font-bold capitalize">{account.kind}</dd></div>
    </dl>
    {saved && <p role="status" className="mt-3 text-sm font-semibold text-settings-accounts">Account save ho gaya.</p>}
    {activeFeedback && <p role="status" className="mt-3 text-sm font-semibold text-settings-accounts">{activeFeedback}</p>}
    {activeError && <p role="alert" className="mt-3 text-sm text-udhaar">{activeError}</p>}
    {editing && <form onSubmit={submit} className="mt-4 grid gap-3 border-t border-line pt-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-semibold">Account ka naam<input required maxLength={100} disabled={mutation.isPending} value={name} onChange={(event) => setName(event.target.value)} className={field} /></label>
        <label className="text-sm font-semibold">{UI_TEXT.openingBalance} (Rs)<input type="number" inputMode="decimal" step="0.01" disabled={mutation.isPending} value={balance} onChange={(event) => setBalance(event.target.value)} placeholder="Khali = Rs 0" className={field} /></label>
        <label className="text-sm font-semibold">{UI_TEXT.openingDate}<input type="date" required max={todayPK()} disabled={mutation.isPending} value={date} onChange={(event) => setDate(event.target.value)} className={field} /><DateFormatHint kind="date" /></label>
      </div>
      {account.kind === "person" && <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={isOwner} disabled={mutation.isPending} onChange={(event) => setIsOwner(event.target.checked)} />Yeh account farm ke malik ka hai</label>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <button disabled={mutation.isPending} className="min-h-11 w-full rounded-xl bg-settings-accounts px-4 font-bold text-white disabled:opacity-50 sm:w-auto">{mutation.isPending ? "Save ho raha hai…" : "Tabdeeli save karein"}</button>
      </div>
      {account.is_farm_cash && <p className="text-sm text-muted">Farm galla band nahi ho sakta.</p>}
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
    queryFn: () => getAccountsPage(page, ACCOUNT_PAGE_SIZE, deferredSearch),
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
      <div className="min-w-0 flex-1"><p className="font-semibold">Khata aur cash ke account</p><p className="text-sm text-muted">Shuruati raqam badalne se purana hisaab bhi badlega.</p></div>
      <button type="button" onClick={() => { setValidation(""); mutation.reset(); setDrawerOpen(true); }} className="min-h-11 w-full rounded-xl bg-settings-accounts px-4 font-bold text-white sm:w-auto">+ Naya account</button>
    </div>
    <label className="block min-w-0 max-w-xl font-semibold">Account dhoondein<input type="search" maxLength={80} value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Naam se dhoondein" className={field} /></label>
    {query.isPending && <p role="status" className="text-muted">Accounts load ho rahe hain…</p>}
    {query.isError && <p role="alert" className="text-udhaar">Account list nahi khuli: {friendlyError(query.error)} <button type="button" onClick={() => void query.refetch()} className="font-semibold underline">Dobara koshish</button></p>}
    {query.data && !query.data.count && <div className="rounded-2xl border border-dashed border-line p-6 text-center"><WalletIcon className="mx-auto text-settings-accounts" /><p className="mt-2 font-semibold">Koi account nahi mila</p><p className="text-sm text-muted">Naya account shamil karein ya search ka naam badlein.</p></div>}
    {query.data && query.data.accounts.length > 0 && <>
      <p className="text-sm text-muted">{query.data.count} account · is safhay par {query.data.accounts.length}</p>
      <div className="grid min-w-0 gap-3">{query.data.accounts.map((account) => <AccountCard key={account.id} account={account} />)}</div>
      {pageCount > 1 && <nav aria-label="Account pages" className="flex items-center justify-between gap-3">
        <button type="button" disabled={page === 0 || query.isFetching} onClick={() => setPage((value) => Math.max(0, value - 1))} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">Pichlay account</button>
        <span className="text-sm text-muted">Safha {page + 1} / {pageCount}</span>
        <button type="button" disabled={page + 1 >= pageCount || query.isFetching} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">Agla account</button>
      </nav>}
    </>}

    {drawerOpen && <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !mutation.isPending) setDrawerOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="new-account-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-paper p-5 shadow-xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3"><div><h2 id="new-account-title" className="font-display text-xl font-bold">Naya account</h2><p className="text-sm text-muted">Naya cash, bank ya person account banayein.</p></div><button type="button" disabled={mutation.isPending} aria-label="Naya account band karein" onClick={() => setDrawerOpen(false)} className="min-h-11 min-w-11 rounded-xl border border-line text-xl">×</button></div>
        <form onSubmit={submit} className="mt-4 grid gap-3">
          <label className="font-semibold">Account ka naam<input required maxLength={100} disabled={mutation.isPending} value={name} onChange={(event) => setName(event.target.value)} className={field} /></label>
          <label className="font-semibold">Qism<select disabled={mutation.isPending} value={kind} onChange={(event) => { const next = event.target.value as typeof kind; setKind(next); if (next !== "person") setIsOwner(false); }} className={field}><option value="cash">Cash</option><option value="bank">Bank</option><option value="person">Person</option></select></label>
          <label className="font-semibold">{UI_TEXT.openingBalance} (Rs)<input type="number" inputMode="decimal" step="0.01" disabled={mutation.isPending} value={balance} onChange={(event) => setBalance(event.target.value)} placeholder="Khali = Rs 0" className={field} /></label>
          <label className="font-semibold">{UI_TEXT.openingDate}<input type="date" required max={todayPK()} disabled={mutation.isPending} value={date} onChange={(event) => setDate(event.target.value)} className={field} /><DateFormatHint kind="date" /></label>
          {kind === "person" && <div><label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" checked={isOwner} disabled={mutation.isPending} onChange={(event) => setIsOwner(event.target.checked)} />Yeh account farm ke malik ka hai</label><p className="text-xs text-muted">Sirf nishan lagay huay Person account owner deposit aur withdrawal mein shamil honge.</p></div>}
          {validation && <p role="alert" className="text-sm text-udhaar">{validation}</p>}
          {mutation.isError && <p role="alert" className="text-sm text-udhaar">Account shamil nahi hua: {friendlyError(mutation.error)}</p>}
          <button disabled={mutation.isPending} className="min-h-12 rounded-xl bg-settings-accounts px-4 font-bold text-white disabled:opacity-50">{mutation.isPending ? "Account save ho raha hai…" : "Account shamil karein"}</button>
        </form>
      </section>
    </div>}
  </section>;
}
