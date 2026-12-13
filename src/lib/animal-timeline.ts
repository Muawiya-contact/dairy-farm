import { addDays, daysBetween } from "./dates";
import { longDate, type Animal, type AnimalCareTask, type AnimalMilk, type AnimalWeightRecord, type Calving, type HealthEvent, type HerdAlert, type Insemination, type MilkShift, type AnimalStatus } from "./farm-data";

export type TimelineSource = "breeding" | "milk" | "weight" | "health" | "farm" | "notes";
export type TimelineItem = { id: string; source: TimelineSource; date: string; title: string; detail: string; actionLabel: string; actionUrl: string; kind: string; editable?: boolean };
export type UpcomingItem = TimelineItem & { daysLeft: number; severity: "overdue" | "today" | "soon" | "upcoming" };
export type TimelineData = {
  milk: (AnimalMilk & { shift: MilkShift })[]; weights: AnimalWeightRecord[]; health: HealthEvent[];
  inseminations: Insemination[]; calvings: Calving[]; careTasks: AnimalCareTask[];
  status: AnimalStatus | undefined; alerts: HerdAlert[];
};
export type TimelineRange = "30" | "90" | "365" | "all" | "custom";
const SOURCE_ORDER: Record<TimelineSource, number> = { breeding: 0, health: 1, weight: 2, milk: 3, farm: 4, notes: 5 };
const dueSeverity = (date: string, today: string): UpcomingItem["severity"] => {
  const difference = daysBetween(today, date);
  return difference < 0 ? "overdue" : difference === 0 ? "today" : difference <= 3 ? "soon" : "upcoming";
};
const dueTitle = (kind: string) => ({ ultrasound: "Ultrasound (PD Check) due", checkup: "Checkup due", dry_off: "Khushk (dry-off) due", calving: "Expected calving", health: "Health task due", reminder: "Reminder" }[kind] ?? "Upcoming task");
const actionFor = (source: TimelineSource, id: string) => ({
  breeding: { actionLabel: "View in Breeding", actionUrl: "/nasl/" }, milk: { actionLabel: "View in Milk", actionUrl: `/janwar/?id=${encodeURIComponent(id)}&tab=milk` },
  weight: { actionLabel: "View in Weights", actionUrl: `/janwar/?id=${encodeURIComponent(id)}&tab=weights` }, health: { actionLabel: "View in Health", actionUrl: `/janwar/?id=${encodeURIComponent(id)}&tab=health` },
  farm: { actionLabel: "View in Animal", actionUrl: `/janwar/?id=${encodeURIComponent(id)}` }, notes: { actionLabel: "View note", actionUrl: `/janwar/?id=${encodeURIComponent(id)}` },
}[source]);

export function buildUpcoming(animal: Animal, data: Pick<TimelineData, "status" | "careTasks" | "alerts" | "health" | "inseminations" | "calvings">, today: string): UpcomingItem[] {
  if (animal.life_status !== "active") return [];
  const items: UpcomingItem[] = [];
  const status = data.status;
  const latestService = [...data.inseminations].sort((a, b) => b.service_date.localeCompare(a.service_date))[0];
  const latestServiceDate = latestService?.service_date ?? status?.service_date;
  const calvedAfterLatestService = !!latestServiceDate && data.calvings.some((calving) => calving.calving_date >= latestServiceDate);
  for (const [kind, date, completed] of [["ultrasound", status?.ultrasound_due, latestService?.ultrasound_date], ["checkup", status?.checkup_due, latestService?.checkup_date], ["dry_off", status?.dry_off_due, latestService?.dry_off_date], ["calving", status?.calving_due, null]] as const) {
    if (completed) continue;
    if (kind === "dry_off" && animal.milking_status === "dry") continue;
    if (kind === "calving" && calvedAfterLatestService) continue;
    if (!date) continue;
    const detail = kind === "ultrasound" || kind === "checkup"
      ? latestService?.service_date ? `AI ${longDate(latestService.service_date)} +${daysBetween(latestService.service_date, date)} din` : `Due ${longDate(date)}`
      : kind === "dry_off" ? "Khushk karne ka waqt"
      : `Expected calving · ${longDate(date)}`;
    items.push({ id: `due:${kind}:${date}`, source: "breeding", kind, date, title: dueTitle(kind), detail, ...actionFor("breeding", animal.id), daysLeft: daysBetween(today, date), severity: dueSeverity(date, today) });
  }
  const latestHealth = new Map<string, HealthEvent>();
  for (const event of [...data.health].sort((a, b) => b.event_date.localeCompare(a.event_date))) {
    const key = `${event.kind}:${event.title.trim().toLocaleLowerCase()}`;
    if (!latestHealth.has(key)) latestHealth.set(key, event);
  }
  for (const event of latestHealth.values()) {
    if (!event.next_due_date) continue;
    items.push({ id: `health-due:${event.id}`, source: "health", kind: "health", date: event.next_due_date, title: `${event.title} due`, detail: `Pichli ${event.title.toLowerCase()} ${longDate(event.event_date)}`, ...actionFor("health", animal.id), daysLeft: daysBetween(today, event.next_due_date), severity: dueSeverity(event.next_due_date, today) });
  }
  for (const task of data.careTasks) {
    if (task.completed_date) continue;
    items.push({ id: `care:${task.id}`, source: "health", kind: task.category, date: task.due_date, title: task.title, detail: task.notes || task.category, ...actionFor("health", animal.id), daysLeft: daysBetween(today, task.due_date), severity: dueSeverity(task.due_date, today) });
  }
  for (const alert of data.alerts) {
    if (alert.animal_id !== animal.id || alert.alert_kind === "ultrasound" || alert.alert_kind === "checkup" || alert.alert_kind === "dry_off" || alert.alert_kind === "calving") continue;
    const kind = alert.alert_kind.includes("health") || alert.alert_kind.includes("care") ? "health" : "reminder";
    const source: TimelineSource = kind === "health" ? "health" : "farm";
    const duplicate = items.some((item) => item.date === alert.due_date && item.source === source
      && (item.title === alert.message || alert.message.toLocaleLowerCase().includes(item.title.toLocaleLowerCase())));
    if (duplicate) continue;
    items.push({ id: `alert:${alert.alert_kind}:${alert.due_date}`, source, kind, date: alert.due_date, title: alert.message, detail: alert.message, ...actionFor(source, animal.id), daysLeft: alert.days_left, severity: dueSeverity(alert.due_date, today) });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function buildAnimalTimeline(animal: Animal, data: TimelineData, today: string): TimelineItem[] {
  const rows: TimelineItem[] = [];
  if (animal.birth_date) rows.push({ id: "farm:birth", source: "farm", kind: "birth", date: animal.birth_date, title: "Paidaish", detail: animal.source === "born" ? "Farm par paida hua" : "Paidaish ki darj shuda tareekh", ...actionFor("farm", animal.id), editable: true });
  if (animal.arrival_date && (animal.source !== "born" || !animal.birth_date)) rows.push({ id: "farm:arrival", source: "farm", kind: "arrival", date: animal.arrival_date, title: "Farm mein aaya", detail: `${animal.source === "purchased" ? "Kharida" : animal.source === "gift" ? "Tohfa" : animal.source === "transfer" ? "Transfer" : "Doosra zariya"}${animal.purchase_price == null ? "" : ` - Rs ${Number(animal.purchase_price).toLocaleString("en-PK")}`}`, ...actionFor("farm", animal.id), editable: true });
  if (animal.exit_date) rows.push({ id: "farm:exit", source: "farm", kind: "exit", date: animal.exit_date, title: animal.life_status === "sold" ? "Farokht" : animal.life_status === "dead" ? "Wafat" : "Farm se nikla", detail: animal.exit_reason || "", ...actionFor("farm", animal.id) });
  const byDay = new Map<string, (AnimalMilk & { shift: MilkShift })[]>();
  for (const row of data.milk) byDay.set(row.shift.milk_date, [...(byDay.get(row.shift.milk_date) ?? []), row]);
  for (const [date, dayRows] of byDay) {
    const total = dayRows.reduce((sum, row) => sum + Number(row.litres), 0);
    const sessions = dayRows.sort((a, b) => ["morning", "noon", "evening"].indexOf(a.shift.shift) - ["morning", "noon", "evening"].indexOf(b.shift.shift)).map((row) => `${({ morning: "Subah", noon: "Dopehar", evening: "Sham" } as Record<string,string>)[row.shift.shift]} ${Number(row.litres).toFixed(1)} L`).join(" + ");
    rows.push({ id: `milk:${date}`, source: "milk", kind: "milk", date, title: date === today ? `Aaj ka doodh: ${total.toFixed(1)} L` : `Doodh: ${total.toFixed(1)} L`, detail: sessions, ...actionFor("milk", animal.id), actionUrl: `/janwar/?id=${encodeURIComponent(animal.id)}&tab=milk&date=${encodeURIComponent(date)}` });
  }
  const weights = [...data.weights].sort((a, b) => a.weight_date.localeCompare(b.weight_date) || a.created_at.localeCompare(b.created_at));
  for (const [index, weight] of weights.entries()) {
    const previous = weights[index - 1];
    const change = previous ? `Pichli weight se farq: ${(weight.weight_kg - previous.weight_kg >= 0 ? "+" : "")}${(weight.weight_kg - previous.weight_kg).toFixed(2)} kg` : "Pehli weight record";
    rows.push({ id: `weight:${weight.id}`, source: "weight", kind: "weight", date: weight.weight_date, title: `Weight: ${Number(weight.weight_kg).toFixed(2)} kg`, detail: change, ...actionFor("weight", animal.id) });
  }
  for (const event of data.health) rows.push({ id: `health:${event.id}`, source: "health", kind: event.kind, date: event.event_date, title: `${event.kind === "vaccination" ? "Vaccination" : event.kind === "deworming" ? "Deworming" : event.kind === "treatment" ? "Treatment" : "Sehat"}: ${event.title}`, detail: [event.vet, event.cost ? `Rs ${Number(event.cost).toLocaleString("en-PK")}` : ""].filter(Boolean).join(" - "), ...actionFor("health", animal.id) });
  for (const event of data.inseminations) rows.push({ id: `breeding:ai:${event.id}`, source: "breeding", kind: "ai", date: event.service_date, title: "AI hui", detail: [event.semen_name, event.technician].filter(Boolean).join(" - "), ...actionFor("breeding", animal.id) });
  for (const event of data.inseminations) {
    if (event.ultrasound_date) rows.push({ id: `breeding:ultrasound:${event.id}`, source: "breeding", kind: "ultrasound", date: event.ultrasound_date, title: "Ultrasound result", detail: event.ultrasound_result || "Result darj nahi", ...actionFor("breeding", animal.id) });
    if (event.checkup_date) rows.push({ id: `breeding:checkup:${event.id}`, source: "breeding", kind: "checkup", date: event.checkup_date, title: "Checkup", detail: event.checkup_result || "Result darj nahi", ...actionFor("breeding", animal.id) });
    if (event.dry_off_date) rows.push({ id: `breeding:dry-off:${event.id}`, source: "breeding", kind: "dry-off", date: event.dry_off_date, title: "Khushk kiya", detail: "Dry-off", ...actionFor("breeding", animal.id) });
  }
  for (const event of data.calvings) rows.push({ id: `breeding:calving:${event.id}`, source: "breeding", kind: "calving", date: event.calving_date, title: "Bachay ki paidaish", detail: event.outcome === "alive" ? "Zinda" : event.outcome, ...actionFor("breeding", animal.id) });
  if (animal.notes?.trim()) rows.push({ id: "notes:animal", source: "notes", kind: "note", date: animal.updated_at.slice(0, 10), title: "Note", detail: animal.notes, ...actionFor("notes", animal.id) });
  const unique = new Map<string, TimelineItem>();
  for (const row of rows) {
    const dedupeKind = row.kind === "calving" && animal.source === "born" && animal.birth_date === row.date ? "birth" : row.kind;
    const dedupe = dedupeKind === "birth" || dedupeKind === "arrival" || dedupeKind === "exit" || dedupeKind === "calving" ? `${dedupeKind}:${row.date}` : row.id;
    if (!unique.has(dedupe)) unique.set(dedupe, row);
  }
  return [...unique.values()].sort((a, b) => b.date.localeCompare(a.date) || SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || a.id.localeCompare(b.id));
}

export function filterAnimalTimeline(items: TimelineItem[], source: TimelineSource | "all", range: TimelineRange, today: string, customFrom = "", customTo = ""): TimelineItem[] {
  const earliest = range === "30" ? addDays(today, -29) : range === "90" ? addDays(today, -89) : range === "365" ? addDays(today, -364) : range === "custom" ? customFrom : "";
  const latest = range === "custom" ? customTo : today;
  return items.filter((item) => (source === "all" || item.source === source) && (!earliest || item.date >= earliest) && (!latest || item.date <= latest));
}

export function pageAnimalTimeline(items: TimelineItem[], page: number, pageSize = 20): { items: TimelineItem[]; hasMore: boolean } {
  const end = page * pageSize;
  return { items: items.slice(0, end), hasMore: items.length > end };
}

export function currentStatusDays(animal: Animal, status: AnimalStatus | undefined, today: string): number | null {
  if (!status) return null;
  const start = status.breeding_status === "pregnant" || status.breeding_status === "inseminated"
    ? status.service_date
    : animal.milking_status === "dry" ? null : status.last_calving_date;
  return start ? Math.max(0, daysBetween(start, today)) : null;
}
