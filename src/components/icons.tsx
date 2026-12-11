import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = (props: P) => ({
  width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
  "aria-hidden": true, ...props,
});

export const HomeIcon = (p: P) => <svg {...base(p)}><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>;
export const CowIcon = (p: P) => <svg {...base(p)}>
  <path d="M7 7 4 5 2.5 7l2.8 3M17 7l3-2 1.5 2-2.8 3" />
  <path d="M8 6 7.5 3.5 10 5M16 6l.5-2.5L14 5" />
  <path d="M6 10c0-3 2.5-5 6-5s6 2 6 5v4c0 4.3-2.5 7-6 7s-6-2.7-6-7z" />
  <path d="M8 15.5c0-1.5 1.7-2.3 4-2.3s4 .8 4 2.3v1c0 1.8-1.7 3-4 3s-4-1.2-4-3z" />
  <path d="M9 10.5h.01M15 10.5h.01M10.5 16.2h.01M13.5 16.2h.01" strokeWidth="2.8" />
</svg>;
// Milk can (gaagar)
export const CanIcon = (p: P) => <svg {...base(p)}><path d="M9 3h6" /><path d="M10 3v3l-3 3v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9l-3-3V3" /><path d="M7 13h10" /></svg>;
export const CalendarIcon = (p: P) => <svg {...base(p)}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></svg>;
export const BookIcon = (p: P) => <svg {...base(p)}><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /></svg>;
export const WalletIcon = (p: P) => <svg {...base(p)}><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18" /><path d="M15 15h3" /></svg>;
export const ReportIcon = (p: P) => <svg {...base(p)}><path d="M5 3h11l3 3v15H5z" /><path d="M16 3v4h4M8 17v-4M12 17V9M16 17v-6" /></svg>;
export const CoinsIcon = (p: P) => <svg {...base(p)}><circle cx="9" cy="9" r="5" /><path d="M9 6v6M7 7.5h3a1.5 1.5 0 0 1 0 3H8M16 7a5 5 0 1 1-1 9.9" /></svg>;
export const BackIcon = (p: P) => <svg {...base(p)}><path d="M15 5l-7 7 7 7" /></svg>;
export const SettingsIcon = (p: P) => <svg {...base(p)}><path d="M10 3.5h4l.6 2.1 1.5.9 2.1-.5 2 3.5-1.5 1.6v1.8l1.5 1.6-2 3.5-2.1-.5-1.5.9-.6 2.1h-4l-.6-2.1-1.5-.9-2.1.5-2-3.5 1.5-1.6v-1.8L3.8 9.5l2-3.5 2.1.5 1.5-.9z" /><circle cx="12" cy="12" r="2.5" /></svg>;
export const SignOutIcon = (p: P) => <svg {...base(p)}><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 7l5 5-5 5M8 12h11" /></svg>;
export const SearchIcon = (p: P) => <svg {...base(p)}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>;
export const PlusIcon = (p: P) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>;
export const MinusIcon = (p: P) => <svg {...base(p)}><path d="M5 12h14" /></svg>;
export const BellIcon = (p: P) => <svg {...base(p)}><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>;
export const SunIcon = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
export const SunriseIcon = (p: P) => <svg {...base(p)}><path d="M3 18h18M5 21h14M12 14V4m-4 4 4-4 4 4" /><path d="M4 14a8 8 0 0 1 16 0" /></svg>;
export const ClockIcon = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
export const HistoryIcon = (p: P) => <svg {...base(p)}><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>;
export const WifiIcon = (p: P) => <svg {...base(p)}><path d="M5 9a11 11 0 0 1 14 0M8 12a6.5 6.5 0 0 1 8 0M11 15a2 2 0 0 1 2 0M12 19h.01" /></svg>;
export const InfoIcon = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" strokeWidth="2.5" /></svg>;
export const WarningIcon = (p: P) => <svg {...base(p)}><path d="m10.3 4.4-7 12.1A1.7 1.7 0 0 0 4.8 19h14.4a1.7 1.7 0 0 0 1.5-2.5l-7-12.1a1.9 1.9 0 0 0-3.4 0Z" /><path d="M12 9v4M12 16h.01" strokeWidth="2.5" /></svg>;
export const StarIcon = (p: P) => <svg {...base(p)}><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z" /></svg>;
export const BabyIcon = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M9 10h.01M15 10h.01M9 15c1.7 1.5 4.3 1.5 6 0M8 3.5l1.5 2M16 3.5l-1.5 2" strokeWidth="2.4" /></svg>;
export const SyringeIcon = (p: P) => <svg {...base(p)}><path d="m4 20 9-9M14 5l5 5M12 7l5 5M3 21l3-1M18 3l3 3M8 16l-2-2m5-1-2-2" /></svg>;
export const StethoscopeIcon = (p: P) => <svg {...base(p)}><path d="M6 3v5a4 4 0 0 0 8 0V3M4 3h4M12 3h4M10 12v2a5 5 0 0 0 10 0v-1" /><circle cx="20" cy="11" r="2" /></svg>;
export const PauseIcon = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M10 8v8M14 8v8" /></svg>;
export const PencilIcon = (p: P) => <svg {...base(p)}><path d="m4 16.5-.8 4.3 4.3-.8L20 7.5 16.5 4z" /><path d="m14.8 5.7 3.5 3.5M4 20h16" /></svg>;
export const TagIcon = (p: P) => <svg {...base(p)}><path d="M20 13 13 20 3 10V4h6z" /><circle cx="7.5" cy="7.5" r="1" /></svg>;
export const WhatsappIcon = (p: P) => <svg {...base(p)}><path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5Z" /><path d="M9 8.5c.5 2 2.5 4 4.5 4.5l1-1 2 1c-.3 1.5-1.5 2.5-3 2-3.5-1-5.5-3-6.5-6.5-.5-1.5.5-2.7 2-3l1 2z" /></svg>;
export const CashIcon = (p: P) => <svg {...base(p)}><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 9h19M12 12h.01" strokeWidth="2.5" /></svg>;
export const MoonIcon = (p: P) => <svg {...base(p)}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>;
export const ShareIcon = (p: P) => <svg {...base(p)}><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" /><path d="M12 3v12M7 8l5-5 5 5" /></svg>;
export const CheckIcon = (p: P) => <svg {...base(p)}><path d="M5 12l5 5 9-10" /></svg>;
export const SaveIcon = (p: P) => <svg {...base(p)}><path d="M5 3h12l4 4v14H3V3z" /><path d="M7 3v6h10V3M7 21v-8h10v8" /></svg>;
export const CloseIcon = (p: P) => <svg {...base(p)}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const PeopleIcon = (p: P) => <svg {...base(p)}><circle cx="9" cy="8" r="3" /><path d="M3.5 20v-1.5a5.5 5.5 0 0 1 11 0V20M17 11a3 3 0 1 0-1.8-5.4M19.5 20v-1.5a5.5 5.5 0 0 0-2.8-4.8" /></svg>;
export const BoxesIcon = (p: P) => <svg {...base(p)}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" /></svg>;
export const ChartIcon = (p: P) => <svg {...base(p)}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>;
export const BankIcon = (p: P) => <svg {...base(p)}><path d="m3 10 9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" /></svg>;
export const BarnIcon = (p: P) => <svg {...base(p)}><path d="M3 10 12 4l9 6v10H3z" /><path d="M8 20v-7h8v7M8 13l4 3 4-3M12 16v4" /></svg>;
export const HeartIcon = (p: P) => <svg {...base(p)}><path d="M20.8 8.7c0 5.2-8.8 11-8.8 11s-8.8-5.8-8.8-11a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z" /><path d="M3.6 12h4l1.5-3 3 6 1.5-3h6.8" /></svg>;
export const CloudIcon = (p: P) => <svg {...base(p)}><path d="M7 18h10a4 4 0 0 0 .4-8A5.7 5.7 0 0 0 6.7 9 4.5 4.5 0 0 0 7 18Z" /><path d="M12 12v7m-3-3 3 3 3-3" /></svg>;
export const LockIcon = (p: P) => <svg {...base(p)}><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></svg>;
export const UnlockIcon = (p: P) => <svg {...base(p)}><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 7.6-1.7M12 14v3" /></svg>;
export const PhoneIcon = (p: P) => <svg {...base(p)}><rect x="6" y="2.5" width="12" height="19" rx="2" /><path d="M10 18.5h4" /></svg>;
export const BuildingIcon = (p: P) => <svg {...base(p)}><path d="M4 21V5l8-3 8 3v16M2 21h20" /><path d="M9 8h.01M15 8h.01M9 12h.01M15 12h.01M10 21v-5h4v5" strokeWidth="2.8" /></svg>;
