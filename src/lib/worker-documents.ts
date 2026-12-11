import type { FarmSettings } from "./settings";
import type { Worker } from "./workers";
import type { WorkerTransaction } from "./worker-profile";
import { formatDay } from "./dates";
import { money } from "./farm-data";
import { installPdfFonts } from "./pdf/fonts";
import { loadPdfLogo } from "./pdf-brand";

const transactionLabel: Record<string, string> = {
  salary: "Salary Payment", loan: "Advance / Loan", loan_cash_repayment: "Loan Repayment",
  loan_salary_deduction: "Salary se loan cut", deduction: "Deduction", bonus: "Bonus",
};

export function workerStatementRows(rows: WorkerTransaction[]) {
  return rows.slice(0, 10);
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
