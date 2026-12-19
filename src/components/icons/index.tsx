import type { ComponentProps, ComponentType } from "react";
import {
  Archive, Baby, Banknote, Bell, BookOpen, Boxes, Building2, CalendarDays,
  ChartNoAxesColumn, Check, ChevronDown, ChevronLeft, CirclePause, Clock3, CloudDownload, Coins,
  Download, EllipsisVertical, LayoutGrid, List, CircleCheck, CircleX, Languages,
  ArrowRight, ChevronRight, ImageUp, Trash2,
  FileChartColumn, HeartPulse, History, House, Info, Landmark, Lock, LockOpen, LogOut,
  Milk, Minus, Moon, Pencil, Phone, Plus, Search, Send, Settings, Share2, Save, Star,
  Stethoscope, Sun, Sunrise, Syringe, Tag, TriangleAlert, Users, WalletCards, Wifi,
  X,
} from "lucide-react";
import { siWhatsapp } from "simple-icons";

type IconProps = ComponentProps<typeof Settings>;
type LucideComponent = ComponentType<IconProps>;

function wrap(Icon: LucideComponent) {
  function IconWrapper(props: IconProps) {
    return <Icon size={22} strokeWidth={2} aria-hidden="true" {...props} />;
  }
  IconWrapper.displayName = `Settings${Icon.displayName ?? "Icon"}`;
  return IconWrapper;
}

export const HomeIcon = wrap(House);
export function CowIcon(props: IconProps) {
  return <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M7 7 4 5 2.5 7l2.8 3M17 7l3-2 1.5 2-2.8 3" />
    <path d="M8 6 7.5 3.5 10 5M16 6l.5-2.5L14 5" />
    <path d="M6 10c0-3 2.5-5 6-5s6 2 6 5v4c0 4.3-2.5 7-6 7s-6-2.7-6-7z" />
    <path d="M8 15.5c0-1.5 1.7-2.3 4-2.3s4 .8 4 2.3v1c0 1.8-1.7 3-4 3s-4-1.2-4-3z" />
    <path d="M9 10.5h.01M15 10.5h.01M10.5 16.2h.01M13.5 16.2h.01" strokeWidth={2.8} />
  </svg>;
}
export const CanIcon = wrap(Milk);
export const CalendarIcon = wrap(CalendarDays);
export const BookIcon = wrap(BookOpen);
export const WalletIcon = wrap(WalletCards);
export const ReportIcon = wrap(FileChartColumn);
export const CoinsIcon = wrap(Coins);
export const BackIcon = wrap(ChevronLeft);
export const SettingsIcon = wrap(Settings);
export const SignOutIcon = wrap(LogOut);
export const SearchIcon = wrap(Search);
export const PlusIcon = wrap(Plus);
export const MinusIcon = wrap(Minus);
export const BellIcon = wrap(Bell);
export const SunIcon = wrap(Sun);
export const SunriseIcon = wrap(Sunrise);
export const ClockIcon = wrap(Clock3);
export const HistoryIcon = wrap(History);
export const WifiIcon = wrap(Wifi);
export const InfoIcon = wrap(Info);
export const WarningIcon = wrap(TriangleAlert);
export const StarIcon = wrap(Star);
export const BabyIcon = wrap(Baby);
export const SyringeIcon = wrap(Syringe);
export const StethoscopeIcon = wrap(Stethoscope);
export const PauseIcon = wrap(CirclePause);
export const PencilIcon = wrap(Pencil);
export const TagIcon = wrap(Tag);
export function WhatsappIcon(props: IconProps) {
  return <svg width={22} height={22} viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="WhatsApp" {...props} style={{ color: "#25D366", ...props.style }}><path d={siWhatsapp.path} /></svg>;
}
export const CashIcon = wrap(Banknote);
export const MoonIcon = wrap(Moon);
export const ShareIcon = wrap(Share2);
export const CheckIcon = wrap(Check);
export const SaveIcon = wrap(Save);
export const CloseIcon = wrap(X);
export const PeopleIcon = wrap(Users);
export const BoxesIcon = wrap(Boxes);
export const ChartIcon = wrap(ChartNoAxesColumn);
export const BankIcon = wrap(Landmark);
export const BarnIcon = wrap(House);
export const HeartIcon = wrap(HeartPulse);
export const CloudIcon = wrap(CloudDownload);
export const LockIcon = wrap(Lock);
export const UnlockIcon = wrap(LockOpen);
export const PhoneIcon = wrap(Phone);
export const BuildingIcon = wrap(Building2);
export const ArchiveIcon = wrap(Archive);
export const FileChartIcon = wrap(FileChartColumn);
export const DownloadIcon = wrap(Download);
export const ChevronDownIcon = wrap(ChevronDown);
export const MoreVerticalIcon = wrap(EllipsisVertical);
export const ListIcon = wrap(List);
export const GridIcon = wrap(LayoutGrid);
export const CircleCheckIcon = wrap(CircleCheck);
export const CircleXIcon = wrap(CircleX);
export const LanguagesIcon = wrap(Languages);
export const ArrowRightIcon = wrap(ArrowRight);
export const ChevronRightIcon = wrap(ChevronRight);
export const ChevronLeftIcon = wrap(ChevronLeft);
export const ImageUpIcon = wrap(ImageUp);
export const TrashIcon = wrap(Trash2);
export const SendIcon = wrap(Send);
