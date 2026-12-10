import { BellIcon, ChartIcon, SettingsIcon } from "./icons";
import { CartIcon, GridIcon, HeartIcon, HerdCowIcon, KitIcon, MilkBottleIcon, ScaleIcon, WheatIcon } from "./janwar-icons";

export const janwarFeatures = [
  { key: "all", title: "Sab janwar", description: "Janwar dhoondein aur record dekhein", Icon: HerdCowIcon, color: "green", href: "/janwar/?view=all" },
  { key: "breeding", title: "Nasl kashi aur hamal", description: "Service aur hamal ka register", Icon: HeartIcon, color: "rose", href: "/nasl/" },
  { key: "health", title: "Sehat aur ilaj", description: "Teekay, vet aur ilaj ka record", Icon: KitIcon, color: "green", href: "/janwar/?view=health" },
  { key: "milk", title: "Doodh ki paidawar", description: "Rozana doodh darj karein", Icon: MilkBottleIcon, color: "blue", href: "/doodh/" },
  { key: "feed", title: "Chara aur khurak", description: "Har janwar ki khurak darj karein", Icon: WheatIcon, color: "amber", href: "/janwar/?view=feed" },
  { key: "weight", title: "Wazan ka record", description: "Wazan aur barhotri dekhein", Icon: ScaleIcon, color: "blue", href: "/janwar/?view=weight" },
  { key: "calves", title: "Bachron ka record", description: "Bachray aur unki paidaish", Icon: HerdCowIcon, color: "amber", href: "/janwar/?view=calves" },
  { key: "trade", title: "Khareed aur farokht", description: "Aamad, khareed aur ruksati", Icon: CartIcon, color: "blue", href: "/janwar/?view=trade" },
  { key: "alerts", title: "Yaad dehani", description: "Aane wale aur reh gaye kaam", Icon: BellIcon, color: "amber", href: "/janwar/?view=alerts" },
  { key: "reports", title: "Report aur jaiza", description: "Rewarh ka tafseeli jaiza", Icon: ChartIcon, color: "green", href: "/reports/animal/" },
  { key: "settings", title: "Farm ki settings", description: "Nasl kashi aur doodh ki settings", Icon: SettingsIcon, color: "slate", href: "/settings/" },
] as const;

export const janwarNav = [
  { key: "", title: "Janwar ka jaiza", href: "/janwar/", Icon: GridIcon },
  ...janwarFeatures,
];
