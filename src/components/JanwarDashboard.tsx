"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { longDate, useFarmData, type HerdAlert } from "@/lib/farm-data";
import { litres } from "@/lib/format";
import { herdOverview } from "@/lib/herd-overview";
import { signedAnimalPhotoUrl } from "@/lib/animal-photos";
import { FarmLoading } from "./FarmDashboard";
import { BackIcon, CalendarIcon, ChartIcon, PlusIcon } from "./icons";
import { GridIcon, HerdCowIcon, KitIcon, MilkBottleIcon, TrophyIcon } from "./janwar-icons";
import { janwarFeatures } from "./janwar-navigation";
import styles from "./JanwarDashboard.module.css";

const overviewLabels = {
  milking: ["Doodh de rahi", "#00975d"],
  pregnant: ["Gaabhan", "#3298f5"],
  dry: ["Khushk", "#ffaf32"],
  calves: ["Bachray", "#a62eb0"],
  other: ["Doosre", "#b9bfcc"],
} as const;

function Activities({ alerts }: { alerts: HerdAlert[] }) {
  return alerts.length ? <ul className={styles.activities}>{alerts.map((alert) => <li key={JSON.stringify([alert.animal_id, alert.alert_kind, alert.due_date, alert.message])}><Link href={`/janwar/?id=${alert.animal_id}`}>
    <span className={styles.activityIcon} data-color={alert.severity === "overdue" ? "rose" : "green"}><CalendarIcon width={16} height={16} /></span>
    <span>{alert.message}</span><time dateTime={alert.due_date} data-color={alert.severity === "overdue" ? "rose" : "blue"}>{longDate(alert.due_date)}</time>
  </Link></li>)}</ul> : <p className={styles.empty}>Koi due kaam darj nahi.</p>;
}

function Thumbnail({ path }: { path: string | null }) {
  const photo = useQuery({ queryKey: ["animal-photo", path], enabled: !!path, queryFn: () => signedAnimalPhotoUrl(path!), staleTime: 30 * 60_000, retry: false });
  // Signed storage URLs are resolved at runtime by the browser.
  // eslint-disable-next-line @next/next/no-img-element
  return photo.data ? <img src={photo.data} alt="" className={styles.thumbnail} /> : <span className={styles.thumbnail}><HerdCowIcon width={17} height={17} /></span>;
}

export default function JanwarDashboard({ showAlerts = false }: { showAlerts?: boolean }) {
  const query = useFarmData("herd");
  if (!query.data) return <FarmLoading error={query.error} retry={() => void query.refetch()} />;

  const { total, counts, distribution, milkDate, producers, alerts } = herdOverview(query.data);
  const upcoming = alerts.filter((entry) => entry.due_date >= query.data.today);
  const stats = [
    { label: "Kul janwar", value: total, Icon: HerdCowIcon, color: "slate" },
    { label: "Doodh de rahi", value: counts.milking, Icon: MilkBottleIcon, color: "blue" },
    { label: "Gaabhan janwar", value: counts.pregnant, Icon: HerdCowIcon, color: "purple" },
    { label: "Khushk janwar", value: counts.dry, Icon: HerdCowIcon, color: "amber" },
    { label: "Bachray", value: counts.calves, Icon: HerdCowIcon, color: "brown" },
    { label: "Ilaj mein janwar", value: counts.sick, Icon: KitIcon, color: "rose" },
  ];
  const distributionRows = (Object.keys(overviewLabels) as (keyof typeof overviewLabels)[]).map((key) => ({
    label: overviewLabels[key][0], color: overviewLabels[key][1], count: distribution[key],
    percent: total ? distribution[key] * 100 / total : 0,
  }));
  let start = 0;
  const segments = distributionRows.filter(({ count }) => count > 0).map(({ color, percent }) => {
    const end = start + percent;
    const segment = `${color} ${start}% ${end}%`;
    start = end;
    return segment;
  });

  return <div className={styles.dashboard}>
    <header className={styles.header}>
      <span className={styles.tileIcon} data-color="green"><HerdCowIcon width={34} height={34} /></span>
      <div className="min-w-0 flex-1">
        <h1>{showAlerts ? "Yaad dehani" : "Janwaron ka intizam"}</h1>
        {!showAlerts && <p>Apne janwar, unki sehat aur doodh ka record dekhein</p>}
      </div>
      {showAlerts ? <Link className={styles.smallLink} href="/janwar/">Jaiza ←</Link>
        : <Link href="/janwar/?view=add" className={styles.primary}><PlusIcon width={18} height={18} /> Naya janwar</Link>}
    </header>
    {showAlerts ? <section className={styles.panel}><Activities alerts={alerts} /></section> : <>
      <section aria-label="Janwaron ki ginti" className={styles.stats}>
        {stats.map(({ label, value, Icon, color }) => <div className={styles.stat} key={label}>
          <Icon className={styles.statIcon} data-color={color} width={37} height={37} />
          <div><div className={styles.statLabel}>{label}</div><strong>{value}</strong></div>
        </div>)}
      </section>
      <section className={styles.panel} aria-labelledby="janwar-features">
        <div className={styles.panelHead}><h2 id="janwar-features"><GridIcon width={18} height={18} /> Zaroori sahulatein</h2></div>
        <div className={styles.features}>{janwarFeatures.map(({ key, title, description, href, Icon, color }) => <Link key={key} href={href} className={styles.feature}>
          <span className={styles.tileIcon} data-color={color}><Icon width={29} height={29} /></span>
          <span className="min-w-0 flex-1"><strong>{title}</strong><small>{description}</small></span>
          <BackIcon width={15} height={15} className="shrink-0 rotate-180" />
        </Link>)}</div>
      </section>
      <div className={styles.bottom}>
        <section className={styles.panel} aria-labelledby="herd-distribution">
          <div className={styles.panelHead}><h2 id="herd-distribution"><ChartIcon width={19} height={19} /> Janwaron ka jaiza</h2></div>
          <div className={styles.overview}>
            <div className={styles.donut} aria-hidden="true" style={{ background: segments.length ? `conic-gradient(${segments.join(",")})` : undefined }}><span><strong>{total}</strong>Kul</span></div>
            <ul className={styles.legend}>{distributionRows.map(({ label, color, count, percent }) => <li key={label}><i style={{ background: color }} /><span>{label}</span><strong>{count}</strong><small>({Math.round(percent)}%)</small></li>)}</ul>
          </div>
        </section>
        <section className={styles.panel} aria-labelledby="herd-activities">
          <div className={styles.panelHead}><h2 id="herd-activities"><CalendarIcon width={18} height={18} /> Aane wale kaam</h2><Link className={styles.smallLink} href="/janwar/?view=alerts">Sab dekhein →</Link></div>
          <Activities alerts={upcoming.slice(0, 5)} />
        </section>
        <section className={styles.panel} aria-labelledby="herd-producers">
          <div className={styles.panelHead}><h2 id="herd-producers"><TrophyIcon className="text-amber-500" width={18} height={18} /> Sab se zyada doodh</h2><Link className={styles.smallLink} href="/reports/animal/milk/">Report →</Link></div>
          {producers.length ? <table className={styles.table}>
            <caption>{longDate(milkDate!)} ki darj paidawar</caption>
            <thead><tr><th scope="col">#</th><th scope="col">Janwar</th><th scope="col">Doodh</th><th scope="col">Haalat</th></tr></thead>
            <tbody>{producers.map(({ animal, litres: milk }, index) => <tr key={animal.id}><td>{index + 1}</td><td>
              <Link href={`/janwar/?id=${animal.id}`}><Thumbnail path={animal.photo_path} /><span>{animal.tag}</span></Link>
            </td><td>{litres(milk)}</td><td><span className={styles.status}>Farm par</span></td></tr>)}</tbody>
          </table> : <p className={styles.empty}>Pichlay saat din ka har janwar ka doodh darj nahi.</p>}
        </section>
      </div>
    </>}
  </div>;
}
