"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cashSaleKey, cashSalesPage, saleNumber, type CashSale } from "@/lib/milk-cash-sales";
import type { MilkShiftName } from "@/lib/milk-shifts";
import { litres, rs } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import VoidCashSaleDialog from "./VoidCashSaleDialog";

export default function CashSaleShiftList({ date, shift, onSaved }: { date: string; shift: MilkShiftName; onSaved: () => Promise<void> }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<CashSale | null>(null);
  const query = useQuery({ queryKey: [...cashSaleKey, date, shift, offset], queryFn: () => cashSalesPage(date, date, shift, null, true, 50, offset) });
  const rows = query.data?.rows ?? [];
  const active = rows.filter((row) => !row.voided_at);
  const total = active.reduce((sum, row) => ({ litres: sum.litres + row.litres, amount: sum.amount + row.final_amount }), { litres: 0, amount: 0 });
  return <section aria-labelledby="cash-shift-title" className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ground px-3 py-2">
      <h2 id="cash-shift-title" className="font-display font-bold"><span aria-hidden="true">▣ </span>Is shift ki naqd sales</h2>
      {!!rows.length && <span className="rounded-full bg-berseem-soft px-3 py-1 text-sm font-bold text-berseem-deep">{litres(total.litres)} · {rs(total.amount)}{query.data!.total_count > 50 ? " · is safhay par" : ""}</span>}
    </header>
    {query.isPending && <p role="status" className="p-3 text-sm text-muted">Naqd sales load ho rahi hain…</p>}
    {query.isError && <p role="alert" className="p-3 text-sm text-udhaar">{friendlyError(query.error)} <button onClick={() => void query.refetch()} className="underline">Dobara koshish</button></p>}
    {query.isSuccess && !rows.length && <p className="p-3 text-sm text-muted">Is shift mein abhi koi naqd sale nahi.</p>}
    {!!rows.length && <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm">
      <thead className="bg-ground text-muted"><tr>{["Sale #","Waqt","Litre","Rate","Amount","Account",""].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id} className="border-t border-line">
        <td className="px-3 py-2 font-bold">{saleNumber(row.sale_no)}</td>
        <td className="px-3 py-2">{new Date(row.created_at).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" })}</td>
        <td className="px-3 py-2">{litres(row.litres)}</td><td className="px-3 py-2">{rs(row.rate)}</td>
        <td className="px-3 py-2 font-bold">{rs(row.final_amount)}</td><td className="px-3 py-2">{row.account_name}</td>
        <td className="px-3 py-2">{row.voided_at ? <span className="text-udhaar">Radd · {row.void_reason}</span> : row.source === "legacy" ? "Purana" : <button type="button" onClick={() => setSelected(row)} className="min-h-11 rounded-lg border border-line px-3">Radd karein</button>}{row.amount_adjusted && <span className="ml-2 text-amber-800">Badla</span>}</td>
      </tr>)}</tbody>
    </table></div>}
    {query.data && query.data.total_count > 50 && <nav className="flex justify-end gap-2 p-2"><button disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))}>Pichla</button><button disabled={offset + 50 >= query.data.total_count} onClick={() => setOffset(offset + 50)}>Agla</button></nav>}
    {selected && <VoidCashSaleDialog sale={selected} onClose={() => setSelected(null)} onSaved={onSaved} />}
  </section>;
}
