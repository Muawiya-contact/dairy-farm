import type { SVGProps } from "react";

type Props = SVGProps<SVGSVGElement>;
const base = { viewBox: "0 0 24 24", width: 24, height: 24, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export const CartIcon = (props: Props) => <svg {...base} {...props}><path d="M2 3h3l3 13h11M6 6h15l-2 7H8" /><circle cx="9" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>;
export const CalendarIcon = (props: Props) => <svg {...base} {...props}><rect x="4" y="5" width="16" height="16" rx="2" /><path d="M8 3v4m8-4v4M4 10h16" /></svg>;
export const ClockIcon = (props: Props) => <svg {...base} {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
export const LayersIcon = (props: Props) => <svg {...base} {...props}><path d="m12 2 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 17l9 5 9-5" /></svg>;
export const EditIcon = (props: Props) => <svg {...base} {...props}><path d="M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4" /></svg>;
export const GridIcon = (props: Props) => <svg {...base} {...props}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>;
export const RefreshIcon = (props: Props) => <svg {...base} {...props}><path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5" /></svg>;
export const SwapIcon = (props: Props) => <svg {...base} {...props}><path d="M3 8h17l-4-4M21 16H4l4 4" /></svg>;
export const WarningIcon = (props: Props) => <svg {...base} {...props}><path d="M10.3 4.5 2.5 18a1.7 1.7 0 0 0 1.5 2.5h16a1.7 1.7 0 0 0 1.5-2.5L13.7 4.5a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01" /></svg>;
export const MoreIcon = (props: Props) => <svg {...base} {...props}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>;
export const MenuIcon = (props: Props) => <svg {...base} {...props}><path d="M3 5h18M3 12h18M3 19h18" /></svg>;
export const ValueIcon = (props: Props) => <svg {...base} {...props}><path d="m8 3 2 4h4l2-4H8Zm2 4c-4 4-6 6-6 10 0 3 3 4 8 4s8-1 8-4c0-4-2-6-6-10m-2 4v7m2-6h-3a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3h-3" /></svg>;
