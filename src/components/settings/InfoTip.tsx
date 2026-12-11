"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { InfoIcon } from "@/components/icons";

type Position = { top: number; left: number; arrow: number; placement: "above" | "below" };

export function InfoTip({ children, label = "Zyada maloomat" }: { children: ReactNode; label?: string }) {
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);

  useEffect(() => {
    if (!open) return;
    const update = () => {
      const button = trigger.current?.getBoundingClientRect();
      const bubble = popover.current?.getBoundingClientRect();
      if (!button || !bubble) return;
      const margin = 8;
      const width = Math.min(280, window.innerWidth - margin * 2);
      const left = Math.max(margin, Math.min(button.left, window.innerWidth - width - margin));
      const above = button.top - bubble.height - 10;
      const placement = above >= margin ? "above" : "below";
      const top = placement === "above" ? above : Math.min(window.innerHeight - bubble.height - margin, button.bottom + 10);
      setPosition({ top: Math.max(margin, top), left, arrow: Math.max(12, Math.min(button.left + button.width / 2 - left, width - 12)), placement });
    };
    const frame = requestAnimationFrame(update);
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node) && !popover.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    };
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return <>
  <span ref={root} className="inline-flex align-middle">
    <button ref={trigger} type="button" aria-label={label} aria-expanded={open} aria-controls={id} title={label}
      onClick={() => { if (!open) setPosition(null); setOpen((current) => !current); }}
      className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-ground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haldi motion-reduce:transition-none">
      <InfoIcon width={18} height={18} />
    </button>
  </span>
  {open && createPortal(<div ref={popover} id={id} role="tooltip" className="fixed z-[100] w-[min(280px,calc(100vw-16px))] rounded-xl border border-line bg-paper p-3 text-left text-sm font-normal text-ink shadow-xl"
      style={position ? { top: position.top, left: position.left } : { top: 8, left: 8, visibility: "hidden" }}>
      {children}
      {position && <span aria-hidden="true" className={`absolute size-3 -translate-x-1/2 rotate-45 border-line bg-paper ${position.placement === "above" ? "-bottom-1.5 border-b border-r" : "-top-1.5 border-l border-t"}`} style={{ left: position.arrow }} />}
    </div>, document.body)}
  </>;
}
