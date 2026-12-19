"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { CloseIcon } from "../icons";

/** Small modal used by the Rozana Checklist: bottom sheet on phones, centred card on laptops. */
export function TaskSheet({ title, sub, busy = false, onClose, children, footer, wide = false }: {
  title: string; sub?: ReactNode; busy?: boolean; onClose: () => void; children: ReactNode; footer: ReactNode; wide?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = ref.current?.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea,button[data-autofocus]");
    (first ?? ref.current)?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);

  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 sm:items-center sm:p-4"
    onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={busy} tabIndex={-1}
      onKeyDown={(event) => { if (event.key === "Escape" && !busy) { event.stopPropagation(); onClose(); } }}
      className={`flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-paper shadow-2xl sm:rounded-2xl ${wide ? "sm:max-w-xl" : "sm:max-w-md"}`}>
      <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0"><h2 id={titleId} className="font-display text-lg font-bold">{title}</h2>{sub && <div className="mt-0.5 text-sm text-muted">{sub}</div>}</div>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Band karein" className="flex min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-ground disabled:opacity-50"><CloseIcon width={18} height={18} /></button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
      <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>
    </div>
  </div>;
}

export const field = "min-h-11 w-full rounded-xl border border-line bg-white px-3 text-ink focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem/30 disabled:bg-ground";
export const primaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-berseem px-4 font-semibold text-white hover:bg-berseem-deep disabled:opacity-60";
export const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 font-semibold text-ink hover:bg-ground disabled:opacity-60";
export const dangerButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-udhaar px-4 font-semibold text-white disabled:opacity-60";
