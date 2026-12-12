"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon } from "@/components/icons";

export type SettingsOption = { value: string; label: string; disabled?: boolean };

export function SettingsSelect({
  label, value, options, onChange, disabled = false, className = "",
}: {
  label: string;
  value: string;
  options: SettingsOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, options.findIndex((option) => option.value === value)));
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const openAt = (index: number) => {
    const enabled = options.map((option, optionIndex) => option.disabled ? -1 : optionIndex).filter((i) => i >= 0);
    if (!enabled.length) return;
    const next = enabled.find((i) => i >= index) ?? enabled.at(-1)!;
    setActiveIndex(next);
    setOpen(true);
  };

  const move = (direction: -1 | 1) => {
    const enabled = options.map((option, optionIndex) => option.disabled ? -1 : optionIndex).filter((i) => i >= 0);
    if (!enabled.length) return;
    const current = enabled.indexOf(activeIndex);
    const next = (current + direction + enabled.length) % enabled.length;
    setActiveIndex(enabled[next]);
  };

  const selectActive = () => {
    const option = options[activeIndex];
    if (!option || option.disabled) return;
    onChange(option.value);
    setOpen(false);
  };

  return <div ref={root} className="relative min-w-0">
    <button
      type="button"
      id={`${id}-trigger`}
      role="combobox"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={`${id}-listbox`}
      aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
      disabled={disabled}
      onClick={() => open ? setOpen(false) : openAt(Math.max(0, options.findIndex((option) => option.value === value)))}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") { event.preventDefault(); if (open) move(1); else openAt(Math.max(0, options.findIndex((option) => option.value === value))); }
        else if (event.key === "ArrowUp") { event.preventDefault(); if (open) move(-1); else openAt(options.length - 1); }
        else if (event.key === "Home" && open) { event.preventDefault(); openAt(0); }
        else if (event.key === "End" && open) { event.preventDefault(); openAt(options.length - 1); }
        else if ((event.key === "Enter" || event.key === " ") && open) { event.preventDefault(); selectActive(); }
      }}
      className={`inline-flex min-h-11 w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-line bg-paper px-3 text-left font-medium text-ink outline-none transition-colors hover:border-settings-farm focus-visible:border-settings-farm focus-visible:ring-2 focus-visible:ring-settings-farm/20 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      <span className="truncate">{selected?.label ?? "Chunein"}</span>
      <ChevronDownIcon width={18} height={18} className={`shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
    </button>
    {open && <div
      id={`${id}-listbox`}
      role="listbox"
      aria-label={label}
      aria-labelledby={`${id}-trigger`}
      className="absolute inset-x-0 top-[calc(100%+0.35rem)] z-50 max-h-64 overflow-y-auto rounded-xl border border-line bg-paper p-1.5 shadow-xl"
    >
      {options.map((option, index) => <div
        key={option.value}
        id={`${id}-option-${index}`}
        role="option"
        aria-selected={option.value === value}
        aria-disabled={option.disabled || undefined}
        onMouseEnter={() => !option.disabled && setActiveIndex(index)}
        onClick={() => { if (option.disabled) return; onChange(option.value); setOpen(false); }}
        className={`flex min-h-11 cursor-pointer items-center justify-between rounded-lg px-3 text-sm ${option.disabled ? "cursor-not-allowed opacity-45" : index === activeIndex ? "bg-settings-farm-soft text-settings-farm" : "hover:bg-ground"}`}
      >
        <span>{option.label}</span>
        {option.value === value && <CheckIcon aria-hidden="true" width={16} height={16} />}
      </div>)}
    </div>}
  </div>;
}
