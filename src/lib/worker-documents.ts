import type { FarmSettings } from "./settings";
import type { Worker } from "./workers";
import type { WorkerTransaction } from "./worker-profile";
import { formatDay } from "./dates";
import { money } from "./farm-data";
import { installPdfFonts } from "./pdf/fonts";
import { formatPdfPrintTimestamp, getPdfLogoFormat, loadPdfLogo } from "./pdf-brand";

const transactionLabel: Record<string, string> = {
  salary: "Salary Payment", loan: "Advance / Loan", loan_cash_repayment: "Loan Repayment",
  loan_salary_deduction: "Salary se loan cut", deduction: "Deduction", bonus: "Bonus",
};

export function workerStatementRows(rows: WorkerTransaction[]) {
  return rows.slice(0, 10);
}

/** Time employed at this farm; this is not a claim about prior experience. */
export function workerFarmTenure(joinedOn: string, today: string): string {
  const joined = /^\d{4}-(\d{2})-(\d{2})$/.exec(joinedOn);
  const current = /^\d{4}-(\d{2})-(\d{2})$/.exec(today);
  if (!joined || !current) return "—";
  const joinedYear = Number(joinedOn.slice(0, 4));
  const currentYear = Number(today.slice(0, 4));
  let months = (currentYear - joinedYear) * 12 + Number(current[1]) - Number(joined[1]);
  if (Number(current[2]) < Number(joined[2])) months -= 1;
  months = Math.max(0, months);
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  if (!years && !remainingMonths) return "Less than 1 month";
  return [
    years ? `${years} year${years === 1 ? "" : "s"}` : "",
    remainingMonths ? `${remainingMonths} month${remainingMonths === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" ");
}

function employmentStatus(worker: Worker): string {
  return worker.active
    ? "Currently working / Kaam kar rahe hain"
    : `Former worker / Retired${worker.retired_on ? ` ${formatDay(worker.retired_on)}` : ""}`;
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

/** Shareable employment record. Private identity and financial fields are intentionally excluded. */
export async function buildWorkerEmploymentPdf(input: {
  farm: FarmSettings;
  worker: Worker;
  today: string;
}): Promise<Uint8Array<ArrayBuffer>> {
  const [{ jsPDF }, { autoTable }, logo] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    loadPdfLogo(),
  ]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  await installPdfFonts(pdf);
  pdf.setProperties({ title: `${input.worker.name} employment profile` });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const tenure = workerFarmTenure(input.worker.joined_on, input.today);

  pdf.addImage(logo, getPdfLogoFormat(), 14, 12, 14, 14);
  pdf.setFont("BricolageGrotesque", "extrabold");
  pdf.setFontSize(18);
  pdf.setTextColor(23, 41, 28);
  pdf.text(input.farm.farm_name, 32, 20);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(83, 95, 86);
  const owner = [input.farm.owner_name, input.farm.contact_phone]
    .filter(Boolean)
    .join(" · ");
  if (owner) pdf.text(owner, 32, 25);
  pdf.setDrawColor(29, 70, 38);
  pdf.setLineWidth(0.55);
  pdf.line(14, 32, pageWidth - 14, 32);

  pdf.setFont("BricolageGrotesque", "extrabold");
  pdf.setFontSize(17);
  pdf.setTextColor(23, 41, 28);
  pdf.text("Employment Profile / Mulazim ka profile", 14, 44);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(83, 95, 86);
  pdf.text(`Record prepared: ${formatPdfPrintTimestamp()}`, 14, 50);

  pdf.setFont("NotoSans", "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(23, 41, 28);
  pdf.text("Employment confirmation / Kaam ki tasdeeq", 14, 62);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(9.5);
  const confirmation = `${input.worker.name} is ${input.worker.active ? "currently working" : "recorded as a former worker"} at ${input.farm.farm_name} as ${input.worker.role ?? "Mulazim"}. The farm record shows a joining date of ${formatDay(input.worker.joined_on)} and ${tenure.toLowerCase()} with this farm.`;
  pdf.text(pdf.splitTextToSize(confirmation, pageWidth - 28), 14, 69);

  autoTable(pdf, {
    startY: 87,
    margin: { left: 14, right: 14 },
    theme: "grid",
    body: [
      ["Worker name / Naam", input.worker.name],
      ["Role / Kaam", input.worker.role ?? "Mulazim"],
      ["Employment status / Haisiyat", employmentStatus(input.worker)],
      ["Joined / Shuruat", formatDay(input.worker.joined_on)],
      ["Time with farm / Farm mein muddat", tenure],
      ["Phone", input.worker.phone ?? "—"],
      ["Email", input.worker.email ?? "—"],
      ["Address / Pata", input.worker.address ?? "—"],
    ],
    styles: {
      font: "NotoSans",
      fontSize: 9,
      cellPadding: 3,
      textColor: [23, 41, 28],
      overflow: "linebreak",
    },
    columnStyles: {
      0: { cellWidth: 65, font: "NotoSans", fontStyle: "bold" },
      1: { cellWidth: pageWidth - 93 },
    },
    alternateRowStyles: { fillColor: [246, 248, 244] },
  });
  const finalY = ((pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 170) + 13;
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(7.8);
  pdf.setTextColor(83, 95, 86);
  const disclaimer = "This is a record-based employment profile for sharing or printing. It is not a government ID, contract, salary certificate, reference, or experience certificate. CNIC and financial information are deliberately excluded.";
  pdf.text(pdf.splitTextToSize(disclaimer, pageWidth - 28), 14, Math.min(finalY, 265));
  return new Uint8Array(pdf.output("arraybuffer"));
}

/** A two-page, front/back A4 print layout. The card is positioned identically for duplex printing. */
export async function buildWorkerCardPdf(input: {
  farm: FarmSettings;
  worker: Worker;
  today: string;
}): Promise<Uint8Array<ArrayBuffer>> {
  if (!input.worker.active) throw new Error("WORKER_CARD_RETIRED");
  const [{ jsPDF }, logo] = await Promise.all([import("jspdf"), loadPdfLogo()]);
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  await installPdfFonts(pdf);
  pdf.setProperties({ title: `${input.worker.name} worker card` });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const cardWidth = 85.6;
  const cardHeight = 54;
  const x = (pageWidth - cardWidth) / 2;
  const y = (pageHeight - cardHeight) / 2;
  const tenure = workerFarmTenure(input.worker.joined_on, input.today);
  const initials = input.worker.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "W";

  const printHint = "Worker card · print double-sided and flip on the long edge";
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(83, 95, 86);
  pdf.text(printHint, pageWidth / 2, y - 8, { align: "center" });
  pdf.setFillColor(29, 86, 51);
  pdf.roundedRect(x, y, cardWidth, cardHeight, 4, 4, "F");
  pdf.addImage(logo, getPdfLogoFormat(), x + 6, y + 6, 10, 10);
  pdf.setFont("NotoSans", "bold");
  pdf.setFontSize(7.8);
  pdf.setTextColor(255, 255, 255);
  pdf.text(input.farm.farm_name, x + 19, y + 10.5);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(5.8);
  pdf.text("WORKER ID · FARM RECORD", x + 19, y + 14.5);
  pdf.setFillColor(232, 241, 232);
  pdf.circle(x + 16, y + 31, 9, "F");
  pdf.setFont("BricolageGrotesque", "extrabold");
  pdf.setFontSize(10);
  pdf.setTextColor(29, 86, 51);
  pdf.text(initials, x + 16, y + 34, { align: "center" });
  pdf.setFont("BricolageGrotesque", "extrabold");
  pdf.setFontSize(11.5);
  pdf.setTextColor(255, 255, 255);
  pdf.text(pdf.splitTextToSize(input.worker.name, 48), x + 29, y + 28);
  pdf.setFont("NotoSans", "bold");
  pdf.setFontSize(7.3);
  pdf.setTextColor(224, 239, 226);
  pdf.text(input.worker.role ?? "Mulazim", x + 29, y + 38);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(6.4);
  pdf.text(`Member since ${formatDay(input.worker.joined_on)}`, x + 29, y + 45);
  pdf.setFillColor(input.worker.active ? 210 : 235, input.worker.active ? 234 : 220, input.worker.active ? 213 : 220);
  pdf.roundedRect(x + 57, y + 43, 22, 6.5, 3.25, 3.25, "F");
  pdf.setFont("NotoSans", "bold");
  pdf.setFontSize(5.8);
  pdf.setTextColor(input.worker.active ? 29 : 83, input.worker.active ? 86 : 95, input.worker.active ? 51 : 86);
  pdf.text(input.worker.active ? "CURRENT STAFF" : "FORMER STAFF", x + 68, y + 47.2, { align: "center" });

  pdf.addPage("a4", "landscape");
  pdf.setFillColor(250, 249, 245);
  pdf.roundedRect(x, y, cardWidth, cardHeight, 4, 4, "F");
  pdf.setDrawColor(29, 86, 51);
  pdf.setLineWidth(0.45);
  pdf.roundedRect(x, y, cardWidth, cardHeight, 4, 4, "S");
  pdf.setFont("NotoSans", "bold");
  pdf.setFontSize(10);
  pdf.setTextColor(23, 41, 28);
  pdf.text("Worker information", x + 7, y + 10);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(6.5);
  pdf.setTextColor(83, 95, 86);
  const details = [
    `Farm: ${input.farm.farm_name}`,
    `Phone: ${input.worker.phone ?? "—"}`,
    `Farm tenure: ${tenure}`,
    `Issued: ${formatDay(input.today)}`,
  ];
  details.forEach((line, index) => pdf.text(line, x + 7, y + 18 + index * 6));
  const address = input.worker.address ? `Address: ${input.worker.address}` : "Address: —";
  pdf.text(pdf.splitTextToSize(address, cardWidth - 14), x + 7, y + 43);
  pdf.setDrawColor(222, 227, 220);
  pdf.line(x + 7, y + 48, x + cardWidth - 7, y + 48);
  pdf.setFontSize(5.3);
  pdf.setTextColor(83, 95, 86);
  pdf.text("For farm identification only. Not a government identity document.", x + cardWidth / 2, y + 51.5, { align: "center" });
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
