import type { FarmSettings } from "./settings";
import type { Worker } from "./workers";
import type { WorkerTransaction } from "./worker-profile";
import { formatDay } from "./dates";
import { money } from "./farm-data";
import { installPdfFonts } from "./pdf/fonts";
import { addPdfDocumentFooter, formatPdfPrintTimestamp, getPdfLogoFormat, loadPdfDeveloperLogo, loadPdfDeveloperQr, loadPdfLogo, pdfTrackingUrl } from "./pdf-brand";
import { signedWorkerPhotoUrl } from "./worker-photos";
import { getSupabase } from "./supabase";

const transactionLabel: Record<string, string> = {
  salary: "Salary Payment", loan: "Advance / Loan", loan_cash_repayment: "Loan Repayment",
  loan_salary_deduction: "Salary se loan cut", deduction: "Deduction", bonus: "Bonus",
};

export function workerStatementRows(rows: WorkerTransaction[]) {
  return rows.slice(0, 10);
}

/** Time employed at this farm; this is not a claim about prior experience. */
export function workerFarmTenure(joinedOn: string, today: string): string {
  return workerServiceDuration([{ started_on: joinedOn, ended_on: today }], today);
}

function validIsoDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export type WorkerServicePeriod = { started_on: string; ended_on: string | null };
function calendarMonthsBetween(start: string, end: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return null;
  const [sy, sm, sd] = start.split("-").map(Number), [ey, em, ed] = end.split("-").map(Number);
  if (!validIsoDay(sy, sm, sd) || !validIsoDay(ey, em, ed)) return null;
  let months = (ey - sy) * 12 + em - sm;
  if (ed < sd) months -= 1;
  return Math.max(0, months);
}

export function workerServiceDuration(periods: WorkerServicePeriod[], today: string): string {
  if (!periods.length || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return "—";
  if (periods.some((period) => calendarMonthsBetween(period.started_on, period.ended_on ?? today) === null)) return "—";
  const totalMonths = periods.reduce((sum, period) => sum + (calendarMonthsBetween(period.started_on, period.ended_on ?? today) ?? 0), 0);
  if (!totalMonths) return "Less than 1 month";
  const years = Math.floor(totalMonths / 12), remainder = totalMonths % 12;
  if (!years && !remainder) return "Less than 1 month";
  return [years ? `${years} year${years === 1 ? "" : "s"}` : "", remainder ? `${remainder} month${remainder === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ");
}

export function workerServiceDurationRoman(periods: WorkerServicePeriod[], today: string): string {
  const english = workerServiceDuration(periods, today);
  if (english === "—") return "—";
  if (english === "Less than 1 month") return "1 maheene se kam";
  const years = /([0-9]+) year/.exec(english)?.[1];
  const months = /([0-9]+) month/.exec(english)?.[1];
  return [years ? `${years} saal` : "", months ? `${months} maheene` : ""].filter(Boolean).join(" ");
}

function assertExportable(worker: Worker, today: string) {
  if (/[\u0600-\u06ff\u0750-\u077f]/u.test(`${worker.name} ${worker.role ?? ""}`)) throw new RangeError("PDF mein Urdu naam ke liye Roman Urdu mein naam aur kaam likhein.");
  if (worker.joined_on > today || (!worker.active && worker.retired_on && worker.retired_on < worker.joined_on)) throw new RangeError("Joining ya retirement date durust karein, phir PDF banayein.");
}

function footer(pdf: InstanceType<typeof import("jspdf").jsPDF>, slug: string) {
  return Promise.all([loadPdfDeveloperLogo(), loadPdfDeveloperQr(pdfTrackingUrl(slug))]).then(([developerLogo, developerQr]) => {
    addPdfDocumentFooter(pdf, { leftLabel: "Worker document", page: 1, pageCount: 1, margin: 14, developerLogo, developerQr, trackingUrl: pdfTrackingUrl(slug), printedAt: formatPdfPrintTimestamp() });
  });
}

async function photoData(worker: Worker): Promise<{ data: string; format: "JPEG" | "PNG" } | null> {
  if (!worker.photo_path) return null;
  try {
    const url = await signedWorkerPhotoUrl(worker.photo_path);
    const response = await fetch(url);
    if (!response.ok) return null;
    const format = worker.photo_path.toLowerCase().endsWith(".png") ? "PNG" : "JPEG";
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { data: `data:image/${format === "PNG" ? "png" : "jpeg"};base64,${btoa(binary)}`, format };
  } catch { return null; }
}

function drawWorkerPhoto(pdf: InstanceType<typeof import("jspdf").jsPDF>, worker: Worker, image: Awaited<ReturnType<typeof photoData>>, x: number, y: number, w: number, h: number) {
  pdf.setFillColor(232, 240, 232); pdf.roundedRect(x, y, w, h, 2, 2, "F");
  if (image) { pdf.addImage(image.data, image.format, x + 0.7, y + 0.7, w - 1.4, h - 1.4); return; }
  const initials = worker.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "W";
  pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(14); pdf.setTextColor(29, 86, 51); pdf.text(initials, x + w / 2, y + h / 2 + 2, { align: "center" });
}

function employmentStatus(input: { worker: Worker; today: string }): string {
  const worker = input.worker;
  return worker.active ? "Currently working / Kaam kar rahe hain" : `Former worker / Retired${worker.retired_on ? ` ${formatDay(worker.retired_on)}` : ""}`;
}

function workerFileStem(worker: Worker): string {
  return worker.name
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || "worker";
}

export function workerProfileFilename(worker: Worker): string {
  return `${workerFileStem(worker)}-W${String(worker.staff_no).padStart(4, "0")}-${worker.active ? "employment-profile" : "service-record"}.pdf`;
}

export function workerCardFilename(worker: Worker): string {
  return `${workerFileStem(worker)}-W${String(worker.staff_no).padStart(4, "0")}-worker-card.pdf`;
}

export function workerNumber(worker: Pick<Worker, "staff_no">): string {
  return `W-${String(worker.staff_no).padStart(4, "0")}`;
}

export type WorkerDocumentRef = { ref_no: string; issued_on: string; note: string | null };

export type WorkerDocumentIssue = { id: string; doc_type: "profile" | "letter" | "card"; ref_no: string; issued_on: string; issued_by: string; note: string | null; created_at: string };

export async function loadWorkerEmploymentPeriods(staffId: string): Promise<WorkerServicePeriod[]> {
  const { data, error } = await getSupabase().from("staff_employment_periods").select("started_on,ended_on").eq("staff_id", staffId).order("started_on");
  if (error) throw error;
  return data ?? [];
}

export async function issueWorkerDocument(staffId: string, docType: WorkerDocumentIssue["doc_type"], note?: string, requestId = crypto.randomUUID()): Promise<WorkerDocumentRef> {
  const { data, error } = await (getSupabase().rpc as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: WorkerDocumentRef[] | null; error: Error | null }>)
    ("issue_worker_document", { p_staff_id: staffId, p_doc_type: docType, p_note: note?.trim() || null, p_request_id: requestId });
  if (error) throw error;
  if (!data?.[0]) throw new Error("Document reference nahin bana.");
  return data[0];
}

export async function loadWorkerDocumentIssues(staffId: string, from = 0, limit = 10): Promise<WorkerDocumentIssue[]> {
  const { data, error } = await getSupabase().from("worker_document_issues").select("id,doc_type,ref_no,issued_on,issued_by,note,created_at").eq("staff_id", staffId).order("created_at", { ascending: false }).range(from, from + limit - 1);
  if (error) throw error;
  return (data ?? []) as WorkerDocumentIssue[];
}

function documentHeader(pdf: InstanceType<typeof import("jspdf").jsPDF>, farm: FarmSettings, ref: WorkerDocumentRef, logo: Uint8Array<ArrayBuffer>) {
  const width = pdf.internal.pageSize.getWidth();
  pdf.addImage(logo, getPdfLogoFormat(), 14, 11, 14, 14);
  pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(17); pdf.setTextColor(23, 41, 28); pdf.text(farm.farm_name, 32, 19);
  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(8); pdf.setTextColor(83, 95, 86);
  const owner = [farm.owner_name, farm.contact_phone].filter(Boolean).join(" · ");
  if (owner) pdf.text(owner, 32, 24);
  if (farm.farm_address) { pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7); pdf.text(farm.farm_address, 32, 28, { maxWidth: width - 112 }); }
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8); pdf.text(`Ref: ${ref.ref_no}`, width - 14, 15, { align: "right" });
  pdf.setFont("NotoSans", "bold"); pdf.text(`Tareekh: ${formatDay(ref.issued_on)}`, width - 14, 21, { align: "right" });
  pdf.setDrawColor(29, 70, 38); pdf.setLineWidth(0.55); pdf.line(14, 31, width - 14, 31);
}

function servicePeriodsLabel(periods: WorkerServicePeriod[], today: string): string {
  return periods.map((period) => `${formatDay(period.started_on)} – ${period.ended_on ? formatDay(period.ended_on) : `Aaj tak · ${formatDay(today)}`}`).join(" · ") || "—";
}

function drawRichText(pdf: InstanceType<typeof import("jspdf").jsPDF>, parts: { text: string; bold?: boolean }[], x: number, y: number, maxWidth: number, lineHeight = 4.7): number {
  let cursorX = x, cursorY = y;
  for (const part of parts) {
    const words = part.text.split(/(\s+)/).filter(Boolean);
    for (const word of words) {
      pdf.setFont("NotoSans", part.bold ? "bold" : "normal"); pdf.setFontSize(9);
      const wordWidth = pdf.getTextWidth(word);
      if (cursorX > x && cursorX + wordWidth > x + maxWidth) { cursorX = x; cursorY += lineHeight; }
      pdf.text(word, cursorX, cursorY); cursorX += wordWidth;
    }
  }
  return cursorY;
}

/** Shareable employment profile; financial and CNIC fields are excluded. */
export async function buildWorkerEmploymentPdf(input: {
  farm: FarmSettings; worker: Worker; today: string; ref?: WorkerDocumentRef; periods?: WorkerServicePeriod[];
}): Promise<Uint8Array<ArrayBuffer>> {
  assertExportable(input.worker, input.today);
  const [{ jsPDF }, { autoTable }, logo, image] = await Promise.all([import("jspdf"), import("jspdf-autotable"), loadPdfLogo(), photoData(input.worker)]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" }); await installPdfFonts(pdf);
  pdf.setProperties({ title: `${input.worker.name} ${input.worker.active ? "employment profile" : "service record"}` });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const periods = input.periods?.length ? input.periods : [{ started_on: input.worker.joined_on, ended_on: input.worker.active ? null : input.worker.retired_on }];
  const tenure = workerServiceDuration(periods, input.today);
  const tenureRoman = workerServiceDurationRoman(periods, input.today);
  const ref = input.ref ?? { ref_no: `W-${String(input.worker.staff_no).padStart(4, "0")}-EMP-${input.today.replaceAll("-", "")}-01`, issued_on: input.today, note: null };
  documentHeader(pdf, input.farm, ref, logo);
  pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(16); pdf.setTextColor(23, 41, 28);
  pdf.text(input.worker.active ? "Mulazim ka Profile / Employment Profile" : "Mulazim ka Profile / Service Record", 14, 41);
  pdf.setFillColor(input.worker.active ? 222 : 239, input.worker.active ? 239 : 239, input.worker.active ? 222 : 239);
  pdf.roundedRect(pageWidth - 69, 35, 55, 9, 3, 3, "F"); pdf.setFont("NotoSans", "bold"); pdf.setFontSize(7); pdf.setTextColor(29, 86, 51);
  pdf.text(input.worker.active ? "KAAM KAR RAHE HAIN · CURRENT" : "RETIRED · SABIQ MULAZIM", pageWidth - 41.5, 40.7, { align: "center" });
  drawWorkerPhoto(pdf, input.worker, image, 14, 48, 19, 22);
  pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(16); pdf.setTextColor(23, 41, 28); pdf.text(input.worker.name, 38, 55);
  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(10); pdf.setTextColor(29, 86, 51); pdf.text(input.worker.role ?? "Mulazim", 38, 62);
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8.5); pdf.setTextColor(83, 95, 86);
  pdf.text(`${workerNumber(input.worker)} · ${input.worker.phone ?? "—"}`, 38, 68);
  drawRichText(pdf, [
    { text: input.worker.name, bold: true }, { text: ` (${workerNumber(input.worker)}) ` },
    { text: input.worker.active ? "abhi " : "pehle " }, { text: input.worker.role ?? "Mulazim", bold: true },
    { text: ` ke taur par ${input.farm.farm_name} mein kaam ${input.worker.active ? "kar rahe hain" : "kar chuke hain"}. Service: ` },
    { text: tenure, bold: true }, { text: "." },
  ], 14, 80, pageWidth - 28);
  pdf.setDrawColor(29, 86, 51); pdf.setLineWidth(0.4); pdf.roundedRect(14, 88, pageWidth - 28, 20, 2, 2, "S");
  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(8); pdf.setTextColor(29, 86, 51); pdf.text("SERVICE PERIOD / MULAZMAT", 18, 94);
  pdf.setFontSize(9); pdf.setTextColor(23, 41, 28); pdf.text(servicePeriodsLabel(periods, input.today), 18, 100, { maxWidth: pageWidth - 36 });
  pdf.setFontSize(9); pdf.text(`Kul muddat / Muddat: ${tenureRoman} · ${tenure}`, 18, 105);
  autoTable(pdf, {
    startY: 113, margin: { left: 14, right: 14 }, theme: "grid",
    body: [
      [{ content: "Naam / Name", styles: { fontStyle: "bold" as const } }, { content: input.worker.name, styles: { fontStyle: "bold" as const } }],
      [{ content: "Worker ID", styles: { fontStyle: "bold" as const } }, { content: workerNumber(input.worker), styles: { fontStyle: "bold" as const } }],
      [{ content: "Kaam / Role", styles: { fontStyle: "bold" as const } }, { content: input.worker.role ?? "—", styles: { fontStyle: "bold" as const } }],
      ["Kaam ki tafseel / Duties", input.worker.duties ?? "—"],
      [{ content: "Haisiyat / Status", styles: { fontStyle: "bold" as const } }, { content: employmentStatus(input), styles: { fontStyle: "bold" as const } }],
      [{ content: "Shuruat / Joined", styles: { fontStyle: "bold" as const } }, { content: formatDay(input.worker.joined_on), styles: { fontStyle: "bold" as const } }],
      ...(!input.worker.active ? [[{ content: "Aakhri din / Last day", styles: { fontStyle: "bold" as const } }, { content: input.worker.retired_on ? formatDay(input.worker.retired_on) : "—", styles: { fontStyle: "bold" } }]] : []),
      [{ content: "Kul muddat / Service", styles: { fontStyle: "bold" as const } }, { content: tenure, styles: { fontStyle: "bold" as const } }],
      [{ content: "Phone", styles: { fontStyle: "bold" as const } }, { content: input.worker.phone ?? "—", styles: { fontStyle: "bold" as const } }],
      ["Email", input.worker.email ?? "—"], ["Pata / Address", input.worker.address ?? "—"],
    ] as import("jspdf-autotable").RowInput[],
    styles: { font: "NotoSans", fontSize: 8.2, cellPadding: 2.1, textColor: [23, 41, 28], overflow: "linebreak" },
    columnStyles: { 0: { cellWidth: 54, fontStyle: "bold" }, 1: { cellWidth: pageWidth - 82 } },
    alternateRowStyles: { fillColor: [246, 248, 244] },
  });
  const lastY = (pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 218;
  const signY = Math.min(lastY + 8, 236);
  pdf.setDrawColor(83, 95, 86); pdf.line(14, signY + 8, 95, signY + 8); pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7); pdf.text(`${input.farm.owner_name ? `${input.farm.owner_name} · ` : ""}Malik ke dastakhat / Owner signature · Tareekh ____`, 14, signY + 12);
  pdf.setLineDashPattern([1.2, 1.2], 0); pdf.roundedRect(pageWidth - 56, signY, 42, 20, 1.5, 1.5, "S"); pdf.setLineDashPattern([], 0); pdf.text("Farm ki mohar / Farm stamp", pageWidth - 35, signY + 11, { align: "center" });
  pdf.setFontSize(6.7); pdf.setTextColor(83, 95, 86);
  const confirmationContacts = [input.farm.owner_name, input.farm.contact_phone].filter(Boolean).join(" · ");
  const disclaimer = `${confirmationContacts ? `Tasdeeq ke liye rabta: ${confirmationContacts}. ` : ""}Yeh farm record se bana profile hai — sarkari ID, contract ya salary certificate nahi. CNIC, tankhwah aur qarz ki maloomat shamil nahi.`;
  pdf.text(pdf.splitTextToSize(disclaimer, pageWidth - 28), 14, Math.min(signY + 23, 258));
  await footer(pdf, "worker-profile");
  return new Uint8Array(pdf.output("arraybuffer"));
}

/** Employment/service confirmation letter with a deliberately optional owner-authored note. */
export async function buildWorkerLetterPdf(input: { farm: FarmSettings; worker: Worker; today: string; ref?: WorkerDocumentRef; periods?: WorkerServicePeriod[]; note?: string | null }): Promise<Uint8Array<ArrayBuffer>> {
  assertExportable(input.worker, input.today);
  const [{ jsPDF }, logo] = await Promise.all([import("jspdf"), loadPdfLogo()]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" }); await installPdfFonts(pdf);
  pdf.setProperties({ title: `${input.worker.name} service letter` });
  const width = pdf.internal.pageSize.getWidth();
  const periods = input.periods?.length ? input.periods : [{ started_on: input.worker.joined_on, ended_on: input.worker.active ? null : input.worker.retired_on }];
  const duration = workerServiceDuration(periods, input.today);
  const durationRoman = workerServiceDurationRoman(periods, input.today);
  const ref = input.ref ?? { ref_no: `W-${String(input.worker.staff_no).padStart(4, "0")}-LTR-${input.today.replaceAll("-", "")}-01`, issued_on: input.today, note: input.note ?? null };
  documentHeader(pdf, input.farm, ref, logo);
  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(11); pdf.setTextColor(23, 41, 28); pdf.text("Bunam: Jis se bhi mutalliq ho / To whom it may concern", 14, 46);
  pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(14); pdf.text(`${input.worker.active ? "Mulazmat ki tasdeeq" : "Kaam ka tasdeeq naama / Service letter"} — ${input.worker.name} (${workerNumber(input.worker)})`, 14, 60, { maxWidth: width - 28 });
  // Keep current and former-worker statements explicit, with key values bold.
  const roman = [
    { text: "Yeh tasdeeq ki jati hai ke " }, { text: input.worker.name, bold: true }, { text: ` (${workerNumber(input.worker)})`, bold: true },
    { text: ` ${input.worker.active ? "" : "ne "}` }, { text: input.worker.role ?? "Mulazim", bold: true },
    { text: ` ke taur par ${input.farm.farm_name} mein ` }, { text: formatDay(input.worker.joined_on), bold: true },
    { text: " se " },
    ...(input.worker.active
      ? [{ text: "kaam kar rahe hain. Aaj tak muddat " }]
      : [{ text: input.worker.retired_on ? formatDay(input.worker.retired_on) : "—", bold: true }, { text: " tak kaam kiya. Kul muddat " }]),
    { text: duration, bold: true }, { text: " hai." },
  ];
  const bodyEnd = drawRichText(pdf, roman, 14, 75, width - 28, 5.2);
  let y = bodyEnd + 12;
  if (input.worker.duties) { y = drawRichText(pdf, [{ text: "Kaam ki tafseel: " }, { text: input.worker.duties, bold: true }], 14, y, width - 28, 5); y += 9; }
  pdf.setDrawColor(29, 86, 51); pdf.roundedRect(14, y, width - 28, 22, 2, 2, "S");
  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9); pdf.setTextColor(29, 86, 51); pdf.text("SERVICE PERIOD / MULAZMAT", 19, y + 6);
  pdf.setTextColor(23, 41, 28); pdf.setFontSize(10); pdf.text(servicePeriodsLabel(periods, input.today), 19, y + 12, { maxWidth: width - 38 });
  pdf.setFontSize(8); pdf.text(`Kul muddat / Muddat: ${durationRoman} · ${duration}`, 19, y + 19);
  y += 31;
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(9); pdf.setTextColor(23, 41, 28);
  const english = `${input.worker.name} (Worker ID ${workerNumber(input.worker)}) worked as ${input.worker.role ?? "Worker"} at ${input.farm.farm_name} from ${formatDay(input.worker.joined_on)} ${input.worker.active ? "to the present" : `to ${input.worker.retired_on ? formatDay(input.worker.retired_on) : "—"}`}, for a total of ${duration}. This letter is issued at the worker's request for general verification.`;
  pdf.text(pdf.splitTextToSize(english, width - 28), 14, y);
  y += 25;
  if (ref.note) { pdf.setFont("NotoSans", "bold"); pdf.text("Malik ka note / Owner's note", 14, y); pdf.setFont("NotoSans", "normal"); pdf.text(pdf.splitTextToSize(ref.note, width - 28), 14, y + 5); y += 17; }
  pdf.setDrawColor(83, 95, 86); pdf.line(14, y + 10, 92, y + 10); pdf.setFont("NotoSans", "bold"); if (input.farm.owner_name) pdf.text(input.farm.owner_name, 14, y + 15); pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8); pdf.text(`Malik, ${input.farm.farm_name}${input.farm.contact_phone ? ` · ${input.farm.contact_phone}` : ""}`, 14, y + 20);
  pdf.setLineDashPattern([1.2, 1.2], 0); pdf.roundedRect(width - 55, y, 41, 20, 1.5, 1.5, "S"); pdf.setLineDashPattern([], 0); pdf.text("Farm ki mohar / Stamp", width - 34.5, y + 11, { align: "center" });
  pdf.setFontSize(7); pdf.setTextColor(83, 95, 86); const contacts = [input.farm.owner_name, input.farm.contact_phone].filter(Boolean).join(" · "); pdf.text(pdf.splitTextToSize(`${contacts ? `Tasdeeq ke liye rabta: ${contacts}. ` : ""}Yeh farm record se jari khat hai, sarkari ID ya contract nahi. Ref: ${ref.ref_no}.`, width - 28), 14, Math.min(y + 27, 258));
  await footer(pdf, "worker-letter");
  return new Uint8Array(pdf.output("arraybuffer"));
}

function cropMarks(pdf: InstanceType<typeof import("jspdf").jsPDF>, x: number, y: number, w: number, h: number) {
  pdf.setDrawColor(23, 41, 28); pdf.setLineWidth(0.2);
  for (const [cx, cy, dx, dy] of [[x,y,-1,-1],[x+w,y,1,-1],[x,y+h,-1,1],[x+w,y+h,1,1]] as const) { pdf.line(cx + dx * 0.8, cy, cx + dx * 3.3, cy); pdf.line(cx, cy + dy * 0.8, cx, cy + dy * 3.3); }
}

/** One-page A4 sheet: two actual CR80 sides side-by-side, plus a larger preview. */
export async function buildWorkerCardPdf(input: { farm: FarmSettings; worker: Worker; today: string; ref?: WorkerDocumentRef; periods?: WorkerServicePeriod[] }): Promise<Uint8Array<ArrayBuffer>> {
  if (!input.worker.active) throw new Error("WORKER_CARD_RETIRED");
  assertExportable(input.worker, input.today);
  const [{ jsPDF }, logo, image, developerLogo] = await Promise.all([import("jspdf"), loadPdfLogo(), photoData(input.worker), loadPdfDeveloperLogo()]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" }); await installPdfFonts(pdf); pdf.setProperties({ title: `${input.worker.name} worker card` });
  const pageWidth = pdf.internal.pageSize.getWidth(), cardW = 85.6, cardH = 54, gap = 7, startX = (pageWidth - cardW * 2 - gap) / 2, cardY = 34;
  const periods = input.periods?.length ? input.periods : [{ started_on: input.worker.joined_on, ended_on: null }];
  const duration = workerServiceDuration(periods, input.today);
  const durationRoman = workerServiceDurationRoman(periods, input.today);
  const ref = input.ref ?? { ref_no: `W-${String(input.worker.staff_no).padStart(4, "0")}-CARD-${input.today.replaceAll("-", "")}-01`, issued_on: input.today, note: null };
  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9); pdf.setTextColor(23, 41, 28); pdf.text("Print ka tareeqa: 100% scale (Fit to page band) par print karein → nishanon par kaat lein → aage aur peeche jor kar laminate karein.", pageWidth / 2, 13, { align: "center", maxWidth: pageWidth - 24 });
  const drawFront = (x: number, y: number, scale: number) => {
    const w = cardW * scale, h = cardH * scale;
    pdf.setFillColor(255, 255, 255); pdf.setDrawColor(29, 86, 51); pdf.roundedRect(x, y, w, h, 3 * scale, 3 * scale, "FD");
    pdf.setFillColor(29, 86, 51); pdf.roundedRect(x, y, w, 18 * scale, 3 * scale, 3 * scale, "F"); pdf.rect(x, y + 12 * scale, w, 6 * scale, "F");
    pdf.addImage(logo, getPdfLogoFormat(), x + 4 * scale, y + 3 * scale, 11 * scale, 11 * scale);
    pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(9 * scale); pdf.setTextColor(255,255,255); pdf.text(input.farm.farm_name, x + 18 * scale, y + 8 * scale, { maxWidth: 47 * scale });
    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(5.1 * scale); pdf.text("MULAZIM CARD · WORKER CARD", x + 18 * scale, y + 14 * scale);
    pdf.setFillColor(227, 240, 228); pdf.roundedRect(x + w - 24 * scale, y + 3 * scale, 21 * scale, 5.5 * scale, 2 * scale, 2 * scale, "F"); pdf.setFontSize(4.2 * scale); pdf.setTextColor(29,86,51); pdf.text("CURRENT STAFF", x + w - 13.5 * scale, y + 6.7 * scale, { align:"center" });
    drawWorkerPhoto(pdf, input.worker, image, x + 4 * scale, y + 22 * scale, 21 * scale, 25 * scale);
    pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(9 * scale); pdf.setTextColor(23,41,28); pdf.text(pdf.splitTextToSize(input.worker.name, 54 * scale).slice(0,2), x + 29 * scale, y + 25 * scale);
    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(6 * scale); pdf.setTextColor(29,86,51); const role = input.worker.role ?? "Mulazim"; pdf.text(pdf.splitTextToSize(role, 54 * scale)[0], x + 29 * scale, y + 34 * scale, { maxWidth:54 * scale });
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(5.5 * scale); pdf.setTextColor(23,41,28);
    pdf.text(`ID: ${workerNumber(input.worker)}`, x + 29 * scale, y + 39 * scale); pdf.text(`Joined: ${formatDay(input.worker.joined_on)}`, x + 29 * scale, y + 43 * scale); pdf.text(`Phone: ${input.worker.phone ?? "—"}`, x + 29 * scale, y + 47 * scale);
    pdf.setFillColor(246,248,244); pdf.rect(x + 1 * scale, y + 49 * scale, w - 2 * scale, 4.5 * scale, "F"); pdf.setFontSize(4.5 * scale); pdf.text(`Issued ${formatDay(input.today)} · Sirf farm ki pehchan ke liye`, x + w/2, y + 52 * scale, { align:"center" });
  };
  const drawBack = (x:number,y:number) => {
    pdf.setFillColor(250,249,245); pdf.setDrawColor(29,86,51); pdf.roundedRect(x,y,cardW,cardH,3,3,"FD");
    pdf.setFont("NotoSans","bold"); pdf.setFontSize(7); pdf.setTextColor(23,41,28); pdf.text("Agar yeh card mile / If found",x+5,y+8);
    pdf.setFont("NotoSans","normal"); pdf.setFontSize(5.4); pdf.text(`Rabta karein: ${input.farm.owner_name ?? "—"} · ${input.farm.contact_phone ?? "—"}`,x+5,y+13,{maxWidth:cardW-10});
    pdf.setFont("NotoSans","bold"); pdf.text(input.farm.farm_name,x+5,y+19,{maxWidth:cardW-10});
    pdf.setFont("NotoSans","normal"); pdf.text(`Farm ka pata: ${input.farm.farm_address || "—"}`,x+5,y+23,{maxWidth:cardW-10});
    pdf.setDrawColor(222,227,220); pdf.line(x+5,y+26,x+cardW-5,y+26);
    pdf.setFont("NotoSans","bold"); pdf.text("Kaam",x+5,y+32); pdf.text("Muddat",x+45,y+32); pdf.text("Hangami rabta",x+5,y+40);
    pdf.setFont("NotoSans","normal"); pdf.text(input.worker.duties ?? "—",x+5,y+36,{maxWidth:36}); pdf.setFontSize(4.5); pdf.text(durationRoman,x+45,y+36,{maxWidth:35}); pdf.text(duration,x+45,y+40,{maxWidth:35});
    pdf.setFont("NotoSans","bold"); pdf.text(input.worker.emergency_contact ? input.worker.emergency_contact : "Pata",x+5,y+44,{maxWidth:cardW-10});
    if (!input.worker.emergency_contact) { pdf.setFont("NotoSans","normal"); pdf.text(input.farm.farm_address || "—",x+5,y+48,{maxWidth:cardW-10}); }
    pdf.addImage(developerLogo,"PNG",x+5,y+48,4,4); pdf.setFont("NotoSans","normal"); pdf.setFontSize(4.2); pdf.text("Developed by Coding Moves · CodingMoves.com · +92 371 0178815 · Sarkari ID nahi",x+10,y+51,{maxWidth:cardW-14});
  };
  const frontX = startX, backX = startX + cardW + gap;
  drawFront(frontX,cardY,1); cropMarks(pdf,frontX,cardY,cardW,cardH); drawBack(backX,cardY); cropMarks(pdf,backX,cardY,cardW,cardH);
  pdf.setFont("NotoSans","bold"); pdf.setFontSize(7); pdf.setTextColor(83,95,86); pdf.text("Sirf dekhne ke liye · Preview",pageWidth/2,101,{align:"center"});
  const previewW = cardW * 1.55;
  drawFront((pageWidth-previewW)/2,108,1.55);
  pdf.setFont("NotoSans","normal"); pdf.setFontSize(6.5); pdf.setTextColor(83,95,86); pdf.text(`Reference: ${ref.ref_no}`,pageWidth/2,202,{align:"center"});
  await footer(pdf,"worker-card");
  return new Uint8Array(pdf.output("arraybuffer"));
}

/** A deliberately compact, one-page receipt. Browser print headers and footers cannot enter this PDF. */
export async function buildWorkerStatementPdf(input: {
  farm: FarmSettings; worker: Worker; rows: WorkerTransaction[]; filter: "all" | "month" | "year";
}): Promise<Uint8Array<ArrayBuffer>> {
  const [{ jsPDF }, { autoTable }, logo] = await Promise.all([import("jspdf"), import("jspdf-autotable"), loadPdfLogo()]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  await installPdfFonts(pdf);
  pdf.setProperties({ title: "Worker salary statement" });
  const filterLabel = input.filter === "month" ? "This month" : input.filter === "year" ? "This year" : "All transactions";
  const rows = workerStatementRows(input.rows);

  pdf.addImage(logo, "PNG", 14, 12, 13, 13);
  pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(18); pdf.setTextColor(23, 41, 28);
  pdf.text(input.farm.farm_name, 31, 19);
  const owner = [input.farm.owner_name, input.farm.contact_phone].filter(Boolean).join(" · ");
  if (owner) { pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8); pdf.setTextColor(83, 95, 86); pdf.text(owner, 31, 24); }
  pdf.setDrawColor(29, 70, 38); pdf.setLineWidth(0.55); pdf.line(14, 31, 196, 31);

  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(13); pdf.setTextColor(23, 41, 28); pdf.text("Worker salary statement", 14, 41);
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(9); pdf.text(`Worker: ${input.worker.name} · ${input.worker.role ?? "Mulazim"}`, 14, 47);
  pdf.text(`Selected filter: ${filterLabel} · Latest ${rows.length} transactions`, 14, 52);

  autoTable(pdf, {
    startY: 59, margin: { left: 14, right: 14 },
    head: [["Date", "Type", "Description", "Amount", "Account"]],
    body: rows.length ? rows.map((row) => [formatDay(row.entry_date), transactionLabel[row.entry_type] ?? row.entry_type, row.description, money(row.amount), row.account_name ?? "—"]) : [["", "", "No transaction for this filter", "", ""]],
    styles: { font: "NotoSans", fontSize: 8.2, cellPadding: 2.1, overflow: "ellipsize" },
    headStyles: { fillColor: [230, 238, 231], textColor: [29, 70, 38], font: "NotoSans", fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 27 }, 1: { cellWidth: 34 }, 2: { cellWidth: 65 }, 3: { cellWidth: 28 }, 4: { cellWidth: 28 } },
  });
  return new Uint8Array(pdf.output("arraybuffer"));
}
