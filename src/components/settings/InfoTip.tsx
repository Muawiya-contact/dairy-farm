import type { ReactNode } from "react";
import { InfoIcon } from "@/components/icons";

export function InfoTip({ children, label = "Zyada maloomat" }: { children: ReactNode; label?: string }) {
  return <details className="group relative inline-flex align-middle">
    <summary aria-label={label} title={label} className="grid size-11 shrink-0 cursor-pointer list-none place-items-center rounded-full text-muted hover:bg-ground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haldi">
      <InfoIcon width={18} height={18} />
    </summary>
    <div className="absolute bottom-full left-0 z-40 mb-2 hidden w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-paper p-3 text-sm font-normal text-ink shadow-lg group-open:block">
      {children}
    </div>
  </details>;
}
