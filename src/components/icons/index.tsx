import type { ComponentProps, ComponentType } from "react";
import {
  Archive, Baby, Banknote, Beef, Bell, BookOpen, Boxes, Building2, CalendarDays,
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
export const CowIcon = wrap(Beef);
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
export const ImageUpIcon = wrap(ImageUp);
export const TrashIcon = wrap(Trash2);
export const SendIcon = wrap(Send);
