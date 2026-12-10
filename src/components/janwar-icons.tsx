import type { SVGProps } from "react";

type Props = SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: Props) {
  return <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" {...props}>{children}</svg>;
}

export const GridIcon = (props: Props) => <Icon {...props}><path d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z" /></Icon>;
export const HeartIcon = (props: Props) => <Icon {...props}><path d="M12 21S1 14.5 1 7.7C1 2 8.3.6 12 5.2 15.7.6 23 2 23 7.7 23 14.5 12 21 12 21Z" /><path d="M2 11h5l2-4 3 9 2-5h7" stroke="white" strokeWidth="1.4" fill="none" /></Icon>;
export const KitIcon = (props: Props) => <Icon {...props}><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2h3a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Zm2 0h4V4h-4Z" /><path d="M12 9v9m-4.5-4.5h9" stroke="white" strokeWidth="2.5" /></Icon>;
export const ScaleIcon = (props: Props) => <Icon {...props}><path d="M3 3h18v3h-8v2h5l4 12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1L6 8h5V6H3Z" /><path d="m10 10 2 5 2-5" stroke="white" strokeWidth="1.5" fill="none" /></Icon>;
export const WheatIcon = (props: Props) => <Icon {...props}><path d="M21 2c1 4-1 6-5 6 0-4 2-6 5-6ZM13 5c2 2 2 5 0 7-3-1-4-4 0-7Zm8 6c-1 4-4 5-7 3 1-3 4-5 7-3ZM8 10c3 2 3 5 1 7-4-1-5-4-1-7Zm8 6c-2 4-5 5-8 3 2-3 5-4 8-3Z" /><path d="m3 22 14-14" stroke="currentColor" strokeWidth="2" /></Icon>;
export const CartIcon = (props: Props) => <Icon {...props}><path d="M1 3h4l1 3h17l-3 9H7L4 5H1Z" /><circle cx="9" cy="20" r="2" /><circle cx="18" cy="20" r="2" /></Icon>;
export const TrophyIcon = (props: Props) => <Icon {...props}><path d="M6 2h12v2h5v2c0 4-3 7-6 7a6 6 0 0 1-4 3v3h4v2H7v-2h4v-3a6 6 0 0 1-4-3c-3 0-6-3-6-7V4h5Zm0 4H3c0 3 2 4 3 5Zm12 0v5c1-1 3-2 3-5Z" /></Icon>;

export const HerdCowIcon = (props: Props) => <Icon {...props} viewBox="0 0 48 36">
  <path d="M5 12c2-3 5-4 9-3 8 2 15 1 21-2l3-3 1-3 2 4 4-2-1 5 3 4-2 4-6-1-4 5-2 5 1 7h-3l-3-8 1-4-7 1-3 4-1 7h-3l1-9-3-1-3 4v6H7l-1-8 2-6-2-4c-2 4-2 9-1 13H3l-1-4c0-4 1-8 3-11Z" />
  <path d="m9 12 7 1 5 3-3 4-6-1-3-4zm16 0 5-1 4 2-3 5-6-1z" fill="white" opacity=".34" />
  <circle cx="42" cy="10" r="1" fill="white" />
</Icon>;

export const MilkBottleIcon = (props: Props) => <Icon {...props}>
  <path d="M8 2h8v3h-1v2l3 3v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V10l3-3V5H8Z" />
  <path d="M8 11h8v9H8zm2-6h4v1h-4z" fill="white" opacity=".37" />
</Icon>;
