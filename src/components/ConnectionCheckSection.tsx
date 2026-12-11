"use client";

import { useQuery } from "@tanstack/react-query";
import { friendlyError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import { requestWithTimeout } from "@/lib/request";
import { CheckIcon, ClockIcon, WarningIcon, WifiIcon } from "@/components/icons";

async function checkConnection(parentSignal: AbortSignal) {
  return requestWithTimeout(async (signal) => {
    const supabase = getSupabase();
    const [settings, animals, customers] = await Promise.all([
      supabase.from("settings").select("id").eq("id", 1).abortSignal(signal).single(),
      supabase.from("animals").select("id", { count: "exact", head: true }).abortSignal(signal),
      supabase.from("customers").select("id", { count: "exact", head: true }).abortSignal(signal),
    ]);
    if (settings.error) throw settings.error;
    if (animals.error) throw animals.error;
    if (customers.error) throw customers.error;
    return { animals: animals.count ?? 0, customers: customers.count ?? 0 };
  }, parentSignal);
}

export function ConnectionCheckSection() {
  const query = useQuery({ queryKey: ["connection-check"], queryFn: ({ signal }) => checkConnection(signal), enabled: false, retry: 1, retryDelay: 750 });
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("dlirssfoazlxzyamsltv") ? "aazmaishi"
    : process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("ylipnghdygpyqlptqazx") ? "asli"
      : "maujooda";
  return <section className="w-full rounded-2xl border border-line bg-paper p-4">
    <header className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-settings-data-soft text-settings-data"><WifiIcon /></span><div className="min-w-0 flex-1"><h2 className="font-display font-bold">Data rabta</h2><p className="text-sm text-muted">{project} farm</p></div>
      {query.isSuccess && <span className="inline-flex items-center gap-1 rounded-full bg-settings-accounts-soft px-2.5 py-1 text-xs font-bold text-settings-accounts"><CheckIcon width={15} height={15} />Theek</span>}
      {query.isError && <span className="inline-flex items-center gap-1 rounded-full bg-udhaar-soft px-2.5 py-1 text-xs font-bold text-udhaar"><WarningIcon width={15} height={15} />Masla</span>}
    </header>
    <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-settings-data px-3 font-semibold text-settings-data disabled:opacity-50">{query.isFetching ? <ClockIcon width={17} height={17} /> : <WifiIcon width={17} height={17} />}{query.isFetching ? "Jaanch ho rahi hai" : "Rabta jaanchein"}</button>
    {query.isSuccess && <p role="status" className="mt-2 text-sm text-settings-accounts">{query.data.animals} janwar · {query.data.customers} customers</p>}
    {query.isError && <p role="alert" className="mt-2 text-sm text-udhaar">Rabta nahi hua: {friendlyError(query.error)}</p>}
  </section>;
}
