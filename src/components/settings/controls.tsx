"use client";

import type { ComponentType, SVGProps } from "react";
import { CalendarIcon, MinusIcon, PlusIcon } from "@/components/icons";
import { formatDay } from "@/lib/dates";

type SettingsFieldIcon = ComponentType<SVGProps<SVGSVGElement>>;

type SwitchProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
};

export function SettingsSwitch({ label, checked, onChange, disabled = false, id }: SwitchProps) {
  return <button
    id={id}
    type="button"
    role="switch"
    aria-label={label}
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex min-h-11 min-w-[3.5rem] items-center rounded-full border-2 p-1 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haldi focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${checked ? "border-berseem bg-berseem" : "border-line bg-ground"}`}
  >
    <span aria-hidden="true" className={`block size-7 rounded-full bg-white shadow-sm transition-transform duration-150 motion-reduce:transition-none ${checked ? "translate-x-5" : "translate-x-0"}`} />
  </button>;
}

type NumberStepperProps = {
  id: string;
  label: string;
  icon?: SettingsFieldIcon;
  value: string;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  compact?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
};

export function NumberStepper({ id, label, icon: Icon, value, min, max, step = 1, suffix, compact = false, disabled = false, onChange }: NumberStepperProps) {
  const parsed = Number(value);
  const canStep = Number.isFinite(parsed);
  const changeBy = (direction: -1 | 1) => {
    const current = canStep ? parsed : min;
    const next = Math.max(min, Math.min(max, current + direction * step));
    const digits = step < 1 ? String(step).split(".")[1]?.length ?? 0 : 0;
    onChange(next.toFixed(digits));
  };
  return <div className="block min-w-0 font-semibold">
    <span className={`${compact ? "sr-only" : "flex items-center gap-2"}`}>{Icon && <Icon width={17} height={17} className="shrink-0 text-settings-farm" />}{label}</span>
    <span className={`mt-1 flex items-stretch ${compact ? "min-h-8 gap-0.5" : "min-h-12 gap-2"}`}>
      <button type="button" aria-label={`${label}: kam karein`} disabled={disabled || (canStep && parsed <= min)}
      onClick={() => changeBy(-1)} className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center ${compact ? "rounded-lg" : "rounded-xl"} border border-line bg-paper text-ink transition-colors hover:bg-ground disabled:opacity-45 motion-reduce:transition-none`}><MinusIcon width={14} height={14} /></button>
      <span className="relative min-w-0 flex-1">
        <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={value} disabled={disabled}
          aria-label={label} onChange={(event) => onChange(event.target.value)}
          className={`w-full rounded-xl border border-line bg-paper text-center tabular-nums outline-none transition-colors focus:border-berseem ${compact ? "min-h-11 min-w-10 rounded-lg px-1 text-sm" : "min-h-12 px-3 pr-12"}`} />
        {suffix && <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 flex items-center text-sm text-muted ${compact ? "right-1.5" : "right-3"}`}>{suffix}</span>}
      </span>
      <button type="button" aria-label={`${label}: barhayein`} disabled={disabled || (canStep && parsed >= max)}
        onClick={() => changeBy(1)} className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center ${compact ? "rounded-lg" : "rounded-xl"} border border-line bg-paper text-ink transition-colors hover:bg-ground disabled:opacity-45 motion-reduce:transition-none`}><PlusIcon width={14} height={14} /></button>
    </span>
  </div>;
}

type DateInputProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  max?: string;
};

/** Keep the displayed date stable across browsers; the native picker remains the input method. */
export function DateInput({ id, label, value, onChange, disabled = false, required = false, max }: DateInputProps) {
  return <span className="settings-date-control relative mt-1 flex min-h-12 w-full items-center gap-3 rounded-xl border border-line bg-paper px-3 text-ink focus-within:border-settings-farm focus-within:ring-2 focus-within:ring-settings-farm/30">
    <CalendarIcon className="shrink-0 text-muted" />
    <span aria-hidden="true" className={value ? "font-semibold" : "text-muted"}>{value ? formatDay(value) : "Tareekh chunein"}</span>
    <input id={id} type="date" value={value} max={max} required={required} disabled={disabled} onChange={(event) => onChange(event.target.value)}
      aria-label={label} className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed" />
  </span>;
}
