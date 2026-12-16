import type { FarmData, Customer, CustomerReport, Payment } from "./farm-data";
import type { FarmSettings } from "./settings";
import type { CustomerPeriodLedgerLine, CustomerPeriodLedgerSummary } from "./reporting";
import { formatDay, formatMonth } from "./dates";
import { downloadBlob } from "./export-data";
import { addPdfDocumentFooter, getPdfLogoFormat, loadPdfDeveloperLogo, loadPdfDeveloperQr, loadPdfLogo, pdfTrackingUrl, formatPdfPrintTimestamp } from "./pdf-brand";
import { PDF_FOOTER_RESERVE_MM } from "./pdf/layout";
import { installPdfFonts } from "./pdf/fonts";
import { SHIFT_LABELS } from "./milk-shifts";
import type { CompanyStatement } from "./company-statement";
import { khataReceiptAmounts, khataSaleStatus, type KhataMilkReceipt, type PaymentReceiptSnapshot } from "./khata-milk";

export type StatementLine = {
  id: string; date: string; detail: string; litres: number | null; charge: number; credit: number;
};

const numeric = (value: number | string | null | undefined) => Number(value ?? 0);
const decimal = (value: number) => Math.abs(value).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pdfMoney = (value: number) => `${value < 0 ? "-" : ""}${decimal(value)}`;
const pdfBalanceValue = (value: number) => `${value > 0 ? "+ " : value < 0 ? "- " : ""}${decimal(value)}`;
const textMoney = (value: number) => `${value < 0 ? "-" : ""}Rs ${decimal(value)}`;
const shiftRank = (detail: string) => {
  const rank = ["Subah doodh", "Dopehr doodh", "Shaam doodh"].indexOf(detail);
  return rank < 0 ? 3 : rank;
};

/** The detail lines come from saved Supabase records; totals remain authoritative in the SQL report. */
export function statementLines(data: Pick<FarmData, "deliveries" | "companyBills" | "payments">, customerId: string, month: string): StatementLine[] {
  const within = (date: string) => date.slice(0, 7) === month;
  return [
    ...data.deliveries.filter((row) => row.customer_id === customerId && within(row.delivery_date)).map((row) => ({
      id: row.id, date: row.delivery_date, detail: `${SHIFT_LABELS[row.shift]} doodh`,
      litres: numeric(row.litres), charge: numeric(row.amount), credit: 0,
    })),
    ...data.companyBills.filter((row) => row.customer_id === customerId && within(row.to_date)).map((row) => ({
      id: row.id, date: row.to_date, detail: `Company parchi (${row.from_date} - ${row.to_date})`,
      litres: numeric(row.litres), charge: numeric(row.amount), credit: 0,
    })),
    ...data.payments.filter((row) => row.customer_id === customerId && within(row.payment_date)).map((row) => ({
      id: row.id, date: row.payment_date, detail: row.kind === "discount" ? "Riayat" : row.kind === "refund" ? "Customer advance wapas" : "Wusooli",
      litres: null, charge: 0, credit: row.kind === "refund" ? -numeric(row.amount) : numeric(row.amount),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date)
    || shiftRank(a.detail) - shiftRank(b.detail) || a.id.localeCompare(b.id));
}

export function balanceLabel(balance: number): string {
  return balance > 0 ? `Baqi ${textMoney(balance)}` : balance < 0 ? `Customer ka advance ${textMoney(-balance)}` : "Hisaab saaf";
}

export function milkReceiptLine(receipt: KhataMilkReceipt): string {
  const paidDate = receipt.payment_date && receipt.payment_date !== receipt.sale_date
    ? ` (${formatDay(receipt.payment_date)})` : "";
  return `Sale raseed ${receipt.id.slice(0, 8)} | ${formatDay(receipt.sale_date)} | ${decimal(receipt.litres)} L @ ${textMoney(receipt.rate)}/L | Bill ${textMoney(receipt.bill)} | Wusooli ${textMoney(receipt.received)}${paidDate}`;
}

export function statementMessage(farm: FarmSettings, customer: Customer, month: string, report: CustomerReport, noonLitres = 0): string {
  return [
    farm.farm_name, farm.contact_phone ? `Rabtay ka number: ${farm.contact_phone}` : "",
    `Assalam o Alaikum ${customer.name},`, `${formatMonth(`${month}-01`)} ka doodh hisaab:`,
    `Pichla baqaya: ${textMoney(numeric(report.previous_balance))}`,
    `Doodh delivery: ${numeric(report.litres)} L`,
    noonLitres > 0 ? `Dopehr delivery: ${noonLitres} L` : "",
    `Doodh / parchi ki raqam: ${textMoney(numeric(report.amount))}`,
    numeric(report.balance_adjustment) ? `Purana Khata: ${textMoney(numeric(report.balance_adjustment))}` : "",
    `Wusooli: ${textMoney(numeric(report.paid))}`,
    `Riayat: ${textMoney(numeric(report.discount))}`,
    numeric(report.refund) ? `Advance wapas: ${textMoney(numeric(report.refund))}` : "",
    balanceLabel(numeric(report.balance)), farm.whatsapp_footer,
  ].filter(Boolean).join("\n");
}

export function customerPeriodStatementMessage(
  farm: FarmSettings,
  customer: Customer,
  from: string,
  to: string,
  report: CustomerPeriodLedgerSummary,
): string {
  const figures = customerPeriodStatementFigures(report);
  const describe = (balance: { label: string; amount: number }) => balance.label === "Hisaab saaf"
    ? "Hisaab saaf" : `${balance.label}: ${textMoney(balance.amount)}`;
  const totalPayable = figures.totalPayable > 0
    ? { label: "Balance Due", amount: figures.totalPayable }
    : figures.totalPayable < 0 ? { label: "Customer Advance", amount: Math.abs(figures.totalPayable) }
      : { label: "Hisaab saaf", amount: 0 };
  return [
    farm.farm_name, farm.contact_phone ? `Rabtay ka number: ${farm.contact_phone}` : "",
    `Assalam o Alaikum ${customer.name},`,
    `${from === to ? "Rozana raseed" : "Khata statement"}: ${formatDay(from)}${from === to ? "" : ` – ${formatDay(to)}`}`,
    `Opening balance: ${describe(figures.openingDescription)}`,
    `Total milk: ${decimal(figures.totalLitres)} L`,
    `Total charges: ${textMoney(figures.charges)}`,
    `Total payable: ${describe(totalPayable)}`,
    `Payments received: ${textMoney(figures.payments)}`,
    `Discounts: ${textMoney(figures.discounts)}`,
    `Refunds: ${textMoney(figures.refunds)}`,
    `Balance adjustments: ${textMoney(figures.balanceAdjustments)}`,
    `Final balance: ${describe(figures.finalDescription)}`,
    farm.whatsapp_footer,
  ].filter(Boolean).join("\n");
}

export function receiptMessage(farm: FarmSettings, customer: Customer, payment: Payment): string {
  return [farm.farm_name, farm.contact_phone ? `Rabtay ka number: ${farm.contact_phone}` : "",
    `${customer.name} se ${textMoney(numeric(payment.amount))} wusooli ${formatDay(payment.payment_date)} ko darj hui.`,
    `Receipt ref: ${payment.id}`, farm.whatsapp_footer].filter(Boolean).join("\n");
}

export function documentFilename(customer: Customer, kind: "bill" | "receipt", suffix: string): string {
  const safeName = customer.name.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "customer";
  return `${kind}-${safeName}-${suffix}.pdf`;
}

type Pdf = InstanceType<typeof import("jspdf").jsPDF>;

function drawWrappedText(pdf: Pdf, text: string, x: number, y: number, width: number, lineHeight: number): number {
  const lines = pdf.splitTextToSize(text, width) as string[];
  pdf.text(lines, x, y);
  return y + lines.length * lineHeight;
}

/** Warm the PDF code and fonts so a later user click can reach the native share sheet promptly. */
export async function prepareCustomerPdf(): Promise<void> {
  const [{ jsPDF }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  await Promise.all([installPdfFonts(new jsPDF()), loadPdfLogo(), loadPdfDeveloperLogo(), loadPdfDeveloperQr()]);
}

function drawHeader(
  pdf: Pdf,
  farm: FarmSettings,
  documentTitle: string,
  logo: Uint8Array<ArrayBuffer>,
  subtitle = "Customer ka hisaab",
): number {
  const right = pdf.internal.pageSize.getWidth() - 14;
  const contentWidth = right - 14;
  const titleWidth = Math.min(90, Math.max(68, contentWidth * 0.34));
  const titleLeft = right - titleWidth;
  const farmWidth = Math.max(70, titleLeft - 38);
  const farmName = farm.farm_name.trim() || "Dairy Farm";
  const owner = [farm.owner_name, farm.contact_phone].filter(Boolean).join(" · ");

  pdf.addImage(logo, getPdfLogoFormat(), 14, 10, 12, 12);
  pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setFontSize(14); pdf.setTextColor(23, 41, 28);
  const nameLines = pdf.splitTextToSize(farmName, farmWidth) as string[];
  pdf.text(nameLines, 30, 16);

  const nameLineHeight = 5.3;
  const ownerY = 16 + nameLines.length * nameLineHeight;
  let leftBottom = ownerY;
  if (owner) {
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(87, 99, 91);
    const ownerLines = pdf.splitTextToSize(`Maalik: ${owner}`, farmWidth) as string[];
    pdf.text(ownerLines, 30, ownerY);
    leftBottom += ownerLines.length * 3.4;
  }

  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(10.5); pdf.setTextColor(29, 70, 38);
  const titleLines = pdf.splitTextToSize(documentTitle, titleWidth) as string[];
  pdf.text(titleLines, right, 16, { align: "right" });
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(50, 62, 53);
  const subtitleLines = pdf.splitTextToSize(subtitle, titleWidth) as string[];
  const subtitleY = 16 + titleLines.length * 4.4 + 1;
  pdf.text(subtitleLines, right, subtitleY, { align: "right" });
  const rightBottom = subtitleY + subtitleLines.length * 3.4;

  const dividerY = Math.max(28, leftBottom, rightBottom, 23) + 3;
  pdf.setDrawColor(29, 70, 38); pdf.setLineWidth(0.7); pdf.line(14, dividerY, right, dividerY);
  return dividerY + 8;
}

function addFooters(pdf: Pdf, footerLabel: string, developerLogo: Uint8Array<ArrayBuffer>, developerQr: string, trackingUrl: string, printedAt: string) {
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    addPdfDocumentFooter(pdf, {
      leftLabel: footerLabel,
      page,
      pageCount: pages,
      margin: 14,
      developerLogo,
      developerQr,
      trackingUrl,
      printedAt,
    });
  }
}

export async function buildCustomerStatementPdf(input: {
  farm: FarmSettings; customer: Customer; month: string; report: CustomerReport; lines: StatementLine[];
  saleDetails?: ReadonlyMap<string, KhataMilkReceipt[]>;
}): Promise<Uint8Array<ArrayBuffer>> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const trackingUrl = pdfTrackingUrl("customer-bill");
  const printedAt = formatPdfPrintTimestamp();
  const [, logo, developerLogo, developerQr] = await Promise.all([installPdfFonts(pdf), loadPdfLogo(), loadPdfDeveloperLogo(), loadPdfDeveloperQr(trackingUrl)]);
  pdf.setProperties({ title: `${input.customer.name} - ${input.month} ka bill` });
  const headerPages = new Set<number>();
  const customerContextPages = new Set<number>();
  let contextTop = 0;
  const drawPageHeader = () => {
    const page = pdf.getNumberOfPages();
    if (headerPages.has(page)) return 37;
    headerPages.add(page);
    return drawHeader(pdf, input.farm, "Customer ka maheena - tafseeli bill", logo);
  };
  const drawCustomerContext = () => {
    if (customerContextPages.has(pdf.getNumberOfPages())) return contextTop;
    customerContextPages.add(pdf.getNumberOfPages());
    let contextY = drawPageHeader();
    pdf.setFontSize(11); pdf.setFont("NotoSans", "bold");
    contextY = drawWrappedText(pdf, `Customer: ${input.customer.name}`, 14, contextY, 180, 5.5) + 1;
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(9);
    if (input.customer.phone) contextY = drawWrappedText(pdf, `Customer phone: ${input.customer.phone}`, 14, contextY, 180, 4.5) + 1;
    contextY = drawWrappedText(pdf, `Maheena: ${formatMonth(`${input.month}-01`)}`, 14, contextY, 180, 4.5) + 2;
    contextTop = contextY;
    return contextTop;
  };
  let y = drawCustomerContext();
  const tableTop = y;
  autoTable(pdf, {
    startY: y, margin: { top: tableTop, left: 14, right: 14, bottom: PDF_FOOTER_RESERVE_MM },
    head: [["Tareekh", "Tafseel", "Doodh (L)", "Raqam (Rs)", "Wusooli (Rs)"]],
    body: input.lines.length ? input.lines.map((line) => [
      line.date, [line.detail, ...(input.saleDetails?.get(line.id) ?? []).map(milkReceiptLine)].join("\n"),
      line.litres == null ? "" : decimal(line.litres),
      line.charge ? pdfMoney(line.charge) : "", line.credit ? pdfMoney(line.credit) : "",
    ]) : [["", "Is maheene koi entry nahi", "", "", ""]],
    styles: { font: "NotoSans", fontSize: 8, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [230, 238, 231], textColor: [29, 70, 38], font: "NotoSans", fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 72 }, 2: { cellWidth: 22 }, 3: { cellWidth: 33 }, 4: { cellWidth: 33 } },
    willDrawPage: () => { drawCustomerContext(); },
  });
  const lastTable = pdf as Pdf & { lastAutoTable?: { finalY: number } };
  y = (lastTable.lastAutoTable?.finalY ?? y) + 10;
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentBottom = pageHeight - PDF_FOOTER_RESERVE_MM - 5;
  if (y + 65 > contentBottom) {
    pdf.addPage();
    y = drawCustomerContext();
  }
  const summary: [string, number][] = [
    ["Pichla baqaya", numeric(input.report.previous_balance)],
    ["Is maheene ki raqam", numeric(input.report.amount)],
    ["Purana Khata", numeric(input.report.balance_adjustment)],
    ["Wusooli", numeric(input.report.paid)],
    ["Riayat", numeric(input.report.discount)],
    ["Advance wapas", numeric(input.report.refund)],
  ];
  pdf.setFontSize(10); pdf.setFont("NotoSans", "normal");
  for (const [label, value] of summary) {
    pdf.text(label, 105, y); pdf.text(pdfMoney(value), 195, y, { align: "right" }); y += 7;
  }
  pdf.setDrawColor(37, 94, 53); pdf.line(105, y - 2, 195, y - 2);
  pdf.setFont("NotoSans", "bold");
  const balance = numeric(input.report.balance);
  pdf.text(balance < 0 ? "Customer ka advance" : "Kul baqi", 105, y + 5);
  pdf.text(pdfMoney(Math.abs(balance)), 195, y + 5, { align: "right" });
  if (input.farm.whatsapp_footer) {
    const footerLines = pdf.splitTextToSize(input.farm.whatsapp_footer, 175) as string[];
    const lineHeight = 4.5;
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8);
    let footerY = y + 19;
    let lineIndex = 0;
    while (lineIndex < footerLines.length) {
      if (footerY > contentBottom) {
        pdf.addPage();
        footerY = drawCustomerContext() + 9;
        pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8);
      }
      const linesThatFit = Math.max(1, Math.floor((contentBottom - footerY) / lineHeight) + 1);
      const pageLines = footerLines.slice(lineIndex, lineIndex + linesThatFit);
      pdf.text(pageLines, 14, footerY);
      lineIndex += pageLines.length;
      footerY += pageLines.length * lineHeight;
    }
  }
  addFooters(pdf, input.customer.name, developerLogo, developerQr, trackingUrl, printedAt);
  return new Uint8Array(pdf.output("arraybuffer"));
}

export function customerPeriodStatementFigures(report: CustomerPeriodLedgerSummary) {
  const openingBalance = numeric(report.opening_balance);
  const closingBalance = numeric(report.closing_balance);
  const totalPayable = openingBalance + numeric(report.charges) - numeric(report.discounts)
    + numeric(report.refunds) + numeric(report.balance_adjustments);
  const balanceDescription = (balance: number) => balance > 0
    ? { label: "Balance Due", amount: balance }
    : balance < 0 ? { label: "Customer Advance", amount: Math.abs(balance) }
      : { label: "Hisaab saaf", amount: 0 };

  return {
    openingBalance,
    totalLitres: numeric(report.litres),
    charges: numeric(report.charges),
    payments: numeric(report.payments),
    discounts: numeric(report.discounts),
    refunds: numeric(report.refunds),
    balanceAdjustments: numeric(report.balance_adjustments),
    totalPayable,
    openingDescription: balanceDescription(openingBalance),
    finalDescription: balanceDescription(closingBalance),
    closingBalance,
  };
}

export function customerPeriodStatementRows(
  lines: CustomerPeriodLedgerLine[],
  deliveryRates: ReadonlyMap<string, number>,
) {
  return lines.map((line) => {
    const litres = line.litres == null ? "-" : decimal(numeric(line.litres));
    const savedRate = deliveryRates.get(line.reference_id);
    const rate = line.entry_kind !== "delivery" ? "-"
      : savedRate != null && numeric(savedRate) > 0 ? decimal(numeric(savedRate))
        : numeric(line.charge) === 0 ? "No charge" : "Not saved";
    const adjustment = numeric(line.refund) - numeric(line.discount) + numeric(line.balance_adjustment);
    return {
      date: formatDay(line.entry_date),
      details: line.detail.trim(),
      litres,
      rate,
      charges: numeric(line.charge) === 0 ? "-" : decimal(numeric(line.charge)),
      payment: numeric(line.payment) === 0 ? "-" : decimal(numeric(line.payment)),
      adjustment: adjustment === 0 ? "-" : pdfBalanceValue(adjustment),
      runningBalance: pdfBalanceValue(numeric(line.running_balance)),
    };
  });
}

/** Build a read-only date-wise statement from the saved customer ledger and its database summary. */
export async function buildCustomerPeriodStatementPdf(input: {
  farm: FarmSettings;
  customer: Customer;
  from: string;
  to: string;
  report: CustomerPeriodLedgerSummary;
  lines: CustomerPeriodLedgerLine[];
  deliveryRates: ReadonlyMap<string, number>;
}): Promise<Uint8Array<ArrayBuffer>> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const trackingUrl = pdfTrackingUrl("customer-statement");
  const printedAt = formatPdfPrintTimestamp();
  const [, logo, developerLogo, developerQr] = await Promise.all([installPdfFonts(pdf), loadPdfLogo(), loadPdfDeveloperLogo(), loadPdfDeveloperQr(trackingUrl)]);
  const periodType = input.from === input.to ? "Rozana raseed"
    : input.from.slice(0, 7) === input.to.slice(0, 7) ? "Mahwari khata statement" : "Muddat ka khata statement";
  const documentTitle = input.from === input.to ? "Rozana Khata Receipt" : "Customer Khata Statement";
  pdf.setProperties({ title: `${input.customer.name} - ${periodType} (${input.from} to ${input.to})` });

  const periodLabel = input.from === input.to ? formatDay(input.from) : `${formatDay(input.from)} - ${formatDay(input.to)}`;
  const headerPages = new Set<number>();
  let tableTop = 0;
  const drawPageHeader = () => {
    const page = pdf.getNumberOfPages();
    if (headerPages.has(page)) return tableTop;
    headerPages.add(page);
    const contextY = drawHeader(pdf, input.farm, documentTitle, logo, "Customer ka khata");
    const right = pdf.internal.pageSize.getWidth() - 14;
    const rightBlockWidth = Math.min(92, (right - 14) * 0.35);
    const leftBlockWidth = right - 14 - rightBlockWidth - 8;

    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9.5); pdf.setTextColor(32, 42, 36);
    const customerLines = pdf.splitTextToSize(`Customer: ${input.customer.name}`, leftBlockWidth) as string[];
    pdf.text(customerLines, 14, contextY);
    const customerLineHeight = 4.2;
    let leftBottom = contextY + customerLines.length * customerLineHeight;
    if (input.customer.phone) {
      pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8.5);
      const phoneLines = pdf.splitTextToSize(`Phone: ${input.customer.phone}`, leftBlockWidth) as string[];
      pdf.text(phoneLines, 14, leftBottom + 1);
      leftBottom += 1 + phoneLines.length * 3.8;
    }

    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9); pdf.setTextColor(32, 42, 36);
    const periodLines = pdf.splitTextToSize(periodType, rightBlockWidth) as string[];
    pdf.text(periodLines, right, contextY, { align: "right" });
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8.5);
    const dateLines = pdf.splitTextToSize(periodLabel, rightBlockWidth) as string[];
    const dateY = contextY + periodLines.length * 4 + 1;
    pdf.text(dateLines, right, dateY, { align: "right" });
    const rightBottom = dateY + dateLines.length * 3.8;
    tableTop = Math.max(leftBottom, rightBottom) + 5;
    return tableTop;
  };
  const y = drawPageHeader();

  const figures = customerPeriodStatementFigures(input.report);
  const body = [
    {
      date: formatDay(input.from),
      details: figures.openingBalance > 0 ? "Opening Balance Due"
        : figures.openingBalance < 0 ? "Opening Customer Advance" : "Opening Balance Clear",
      litres: "-",
      rate: "-",
      charges: "-",
      payment: "-",
      adjustment: "-",
      runningBalance: pdfBalanceValue(figures.openingBalance),
    },
    ...customerPeriodStatementRows(input.lines, input.deliveryRates),
  ];
  const availableTableWidth = pdf.internal.pageSize.getWidth() - 28;
  const fixedColumnWidths = [23, 53, 26, 30, 31, 34, 31];
  const columnWidths = [...fixedColumnWidths, availableTableWidth - fixedColumnWidths.reduce((sum, width) => sum + width, 0)];
  autoTable(pdf, {
    startY: y,
    head: [["Tareekh", "Tafseel", "Doodh (L)", "Rate (Rs/L)", "Charges (Rs)", "Payment\nreceived (Rs)", "Adjustment (Rs)", "Running\nbalance (Rs)" ]],
    body: body.map((row) => [row.date, row.details, row.litres, row.rate, row.charges, row.payment, row.adjustment, row.runningBalance]),
    styles: { font: "NotoSans", fontSize: 8.2, cellPadding: 2, overflow: "linebreak", lineColor: [226, 229, 223], lineWidth: 0.15, valign: "middle" },
    headStyles: { fillColor: [230, 238, 231], textColor: [29, 70, 38], font: "NotoSans", fontStyle: "bold" },
    alternateRowStyles: { fillColor: [250, 251, 248] },
    columnStyles: {
      0: { cellWidth: columnWidths[0] }, 1: { cellWidth: columnWidths[1] },
      2: { cellWidth: columnWidths[2], halign: "right" }, 3: { cellWidth: columnWidths[3], halign: "right" },
      4: { cellWidth: columnWidths[4], halign: "right" }, 5: { cellWidth: columnWidths[5], halign: "right" },
      6: { cellWidth: columnWidths[6], halign: "right" }, 7: { cellWidth: columnWidths[7], halign: "right" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === 0) {
        data.cell.styles.fillColor = [245, 247, 242];
        data.cell.styles.fontStyle = "bold";
      }
    },
    willDrawPage: () => { drawPageHeader(); },
    margin: { top: y + 2, left: 14, right: 14, bottom: PDF_FOOTER_RESERVE_MM },
  });

  const tableEndY = (pdf as Pdf & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7); pdf.setTextColor(87, 99, 91);
  pdf.text("Positive adjustments add to the amount due; negative adjustments reduce it. A negative running balance is customer advance.", 14, tableEndY + 3);
  const summaryY = tableEndY + 6;
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentBottom = pageHeight - PDF_FOOTER_RESERVE_MM - 5;
  const amount = (value: number) => `Rs ${decimal(Math.abs(value))}`;
  const balanceText = (value: { label: string; amount: number }) => value.label === "Hisaab saaf"
    ? "Rs 0.00" : `${value.label}: ${amount(value.amount)}`;
  const adjustmentText = figures.balanceAdjustments === 0 ? amount(0)
    : `${figures.balanceAdjustments > 0 ? "+" : "−"} ${amount(figures.balanceAdjustments)}`;
  const summaryRows = [
    ["Opening Balance", balanceText(figures.openingDescription)],
    ["Total Milk", `${decimal(figures.totalLitres)} L`],
    ["Total Charges", amount(figures.charges)],
    ["Total Payments Received", amount(figures.payments)],
    ["Discounts", amount(figures.discounts)],
    ["Refunds", amount(figures.refunds)],
    ["Balance Adjustments", adjustmentText],
    ["Total Payable", balanceText({ label: figures.totalPayable > 0 ? "Balance Due" : figures.totalPayable < 0 ? "Customer Advance" : "Hisaab saaf", amount: Math.abs(figures.totalPayable) })],
    ["Final Balance", balanceText(figures.finalDescription)],
  ];
  autoTable(pdf, {
    startY: summaryY + 1,
    pageBreak: "avoid",
    head: [["Grand Summary", "Kul raqam"]],
    body: summaryRows,
    theme: "grid",
    styles: {
      font: "NotoSans", fontSize: 8,
      cellPadding: { top: 1.2, right: 3, bottom: 1.2, left: 3 },
      lineColor: [226, 229, 223], lineWidth: 0.15,
    },
    headStyles: { fillColor: [29, 70, 38], textColor: [255, 255, 255], font: "NotoSans", fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 130 }, 1: { cellWidth: 139, halign: "right" } },
    margin: { top: y + 2, left: 14, right: 14, bottom: PDF_FOOTER_RESERVE_MM },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === summaryRows.length - 1) {
        data.cell.styles.fillColor = [230, 238, 231];
        data.cell.styles.textColor = [29, 70, 38];
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fontSize = 8.5;
      }
    },
    willDrawPage: () => { drawPageHeader(); },
  });
  const lastSummaryY = (pdf as Pdf & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? summaryY + 65;
  if (input.farm.whatsapp_footer) {
    const footerLines = pdf.splitTextToSize(input.farm.whatsapp_footer, 145) as string[];
    const lineHeight = 4.5;
    let footerY = lastSummaryY + 5;
    let lineIndex = 0;
    while (lineIndex < footerLines.length) {
      if (footerY + lineHeight > contentBottom) {
        pdf.addPage();
        footerY = drawPageHeader() + 9;
      }
      pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8); pdf.setTextColor(50, 62, 53);
      const linesThatFit = Math.max(1, Math.floor((contentBottom - footerY) / lineHeight) + 1);
      const pageLines = footerLines.slice(lineIndex, lineIndex + linesThatFit);
      pdf.text(pageLines, 14, footerY);
      lineIndex += pageLines.length;
      footerY += pageLines.length * lineHeight;
    }
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    addPdfDocumentFooter(pdf, { leftLabel: input.customer.name, page, pageCount: pages, margin: 14, developerLogo, developerQr, trackingUrl, printedAt });
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

export async function buildCompanyDeliveryStatementPdf(input: {
  farm: FarmSettings;
  customer: Customer;
  from: string;
  to: string;
  statement: CompanyStatement;
}): Promise<Uint8Array<ArrayBuffer>> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const trackingUrl = pdfTrackingUrl("company-delivery-statement");
  const printedAt = formatPdfPrintTimestamp();
  const [, logo, developerLogo, developerQr] = await Promise.all([installPdfFonts(pdf), loadPdfLogo(), loadPdfDeveloperLogo(), loadPdfDeveloperQr(trackingUrl)]);
  const title = "Company Delivery Statement";
  pdf.setProperties({ title: `${input.customer.name} - ${title} (${input.from} to ${input.to})` });
  const headerPages = new Set<number>();
  let tableTop = 0;
  const drawPageHeader = () => {
    const page = pdf.getNumberOfPages();
    if (headerPages.has(page)) return tableTop;
    headerPages.add(page);
    const contextY = drawHeader(pdf, input.farm, title, logo, "Company ka delivery aur settlement hisaab");
    const right = pdf.internal.pageSize.getWidth() - 14;
    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9.5); pdf.setTextColor(32, 42, 36);
    const nameLines = pdf.splitTextToSize(`Company: ${input.customer.name}`, 155) as string[];
    pdf.text(nameLines, 14, contextY);
    let leftBottom = contextY + nameLines.length * 4.2;
    if (input.customer.phone) {
      pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8.5);
      const phoneLines = pdf.splitTextToSize(`Phone: ${input.customer.phone}`, 155) as string[];
      pdf.text(phoneLines, 14, leftBottom + 1);
      leftBottom += 1 + phoneLines.length * 3.8;
    }
    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9); pdf.setTextColor(32, 42, 36);
    pdf.text("Muddat", right, contextY, { align: "right" });
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8.5);
    pdf.text(`${formatDay(input.from)} - ${formatDay(input.to)}`, right, contextY + 5, { align: "right" });
    tableTop = Math.max(leftBottom, contextY + 9) + 4;
    return tableTop;
  };

  const deliveryRows = input.statement.deliveries.length ? input.statement.deliveries.map((row) => [
    formatDay(row.date), SHIFT_LABELS[row.shift as keyof typeof SHIFT_LABELS] ?? row.shift,
    decimal(row.litres),
    `F ${row.fat == null ? "—" : decimal(row.fat)} · S ${row.snf == null ? "—" : decimal(row.snf)} · LR ${row.lr == null ? "—" : decimal(row.lr)}`,
    row.baseRate == null ? "Not saved" : pdfMoney(row.baseRate),
    row.appliedRate == null ? "Not saved" : pdfMoney(row.appliedRate),
    row.gross == null ? "—" : pdfMoney(row.gross),
    row.qualityAdjustment == null ? "—" : pdfBalanceValue(row.qualityAdjustment),
    row.net == null ? "—" : pdfMoney(row.net),
  ]) : [["", "", "", "Is muddat mein koi company delivery darj nahi", "", "", "", "", ""]];
  autoTable(pdf, {
    startY: drawPageHeader(),
    head: [["Tareekh", "Shift", "Doodh (L)", "Quality avg", "Base rate", "Laagu rate", "Gross (Rs)", "Quality adjustment (Rs)", "Calculated net (Rs)"]],
    body: deliveryRows,
    styles: { font: "NotoSans", fontSize: 7.4, cellPadding: 1.8, overflow: "linebreak", lineColor: [226, 229, 223], lineWidth: 0.15, valign: "middle" },
    headStyles: { fillColor: [230, 238, 231], textColor: [29, 70, 38], font: "NotoSans", fontStyle: "bold" },
    alternateRowStyles: { fillColor: [250, 251, 248] },
    columnStyles: {
      0: { cellWidth: 22 }, 1: { cellWidth: 19 }, 2: { cellWidth: 19, halign: "right" },
      3: { cellWidth: 40 }, 4: { cellWidth: 24, halign: "right" }, 5: { cellWidth: 24, halign: "right" },
      6: { cellWidth: 27, halign: "right" }, 7: { cellWidth: 34, halign: "right" }, 8: { cellWidth: 30, halign: "right" },
    },
    margin: { top: tableTop, left: 14, right: 14, bottom: PDF_FOOTER_RESERVE_MM },
    willDrawPage: () => { drawPageHeader(); },
  });
  let y = ((pdf as Pdf & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableTop) + 6;
  const pageHeight = pdf.internal.pageSize.getHeight();
  if (y + 34 > pageHeight - PDF_FOOTER_RESERVE_MM) { pdf.addPage(); y = drawPageHeader(); }
  pdf.setFont("NotoSans", "bold"); pdf.setFontSize(9); pdf.setTextColor(29, 70, 38);
  pdf.text("Company slips and settlement", 14, y);
  y += 3;
  const billRows = input.statement.bills.length ? input.statement.bills.map((bill) => [
    `${formatDay(bill.from)} - ${formatDay(bill.to)}`, decimal(bill.litres), pdfMoney(bill.net),
    bill.comparisonAdjustment == null ? bill.comparisonReason === "overlapping_slips" ? "Overlapping slips"
      : bill.comparisonReason === "missing_rate_history" ? "Missing delivery rate" : "Partial range" : pdfBalanceValue(bill.comparisonAdjustment),
    bill.paid ? pdfMoney(bill.paid) : "—", pdfMoney(bill.outstanding),
    bill.status === "paid" ? `Wasool${bill.paymentDate ? ` · ${formatDay(bill.paymentDate)}` : ""}${bill.account ? ` · ${bill.account}` : ""}`
      : bill.status === "zero" ? "Zero bill" : "Abhi wasool nahi",
  ]) : [["", "", "", "", "", "", "Is muddat mein company slip darj nahi"]];
  autoTable(pdf, {
    startY: y + 2,
    head: [["Slip ki muddat", "Slip doodh (L)", "Net bill (Rs)", "Slip adjustment (Rs)", "Wusooli (Rs)", "Baqi (Rs)", "Payment state"]],
    body: billRows,
    styles: { font: "NotoSans", fontSize: 7.8, cellPadding: 2, overflow: "linebreak", lineColor: [226, 229, 223], lineWidth: 0.15, valign: "middle" },
    headStyles: { fillColor: [29, 70, 38], textColor: [255, 255, 255], font: "NotoSans", fontStyle: "bold" },
    alternateRowStyles: { fillColor: [250, 251, 248] },
    columnStyles: {
      0: { cellWidth: 40 }, 1: { cellWidth: 26, halign: "right" }, 2: { cellWidth: 30, halign: "right" },
      3: { cellWidth: 34, halign: "right" }, 4: { cellWidth: 28, halign: "right" }, 5: { cellWidth: 28, halign: "right" },
      6: { cellWidth: 75 },
    },
    margin: { top: tableTop, left: 14, right: 14, bottom: PDF_FOOTER_RESERVE_MM },
    willDrawPage: () => { drawPageHeader(); },
  });
  y = ((pdf as Pdf & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 6;
  const totalRows = [
    ["Delivered milk", `${decimal(input.statement.totals.litres)} L`],
    ["Weighted quality (FAT / SNF / LR)", `${input.statement.totals.fat == null ? "—" : decimal(input.statement.totals.fat)} / ${input.statement.totals.snf == null ? "—" : decimal(input.statement.totals.snf)} / ${input.statement.totals.lr == null ? "—" : decimal(input.statement.totals.lr)}`],
    ["Quality coverage (FAT / SNF / LR)", `${decimal(input.statement.totals.fatCoverageLitres)} L / ${decimal(input.statement.totals.snfCoverageLitres)} L / ${decimal(input.statement.totals.lrCoverageLitres)} L`],
    ["Gross at base rate", pdfMoney(input.statement.totals.gross)],
    ["Quality rate adjustment", pdfBalanceValue(input.statement.totals.qualityAdjustment)],
    ["Calculated delivery value", pdfMoney(input.statement.totals.calculatedNet)],
    ["Company bills (net)", pdfMoney(input.statement.totals.billNet)],
    ["Slip adjustments for full periods", pdfBalanceValue(input.statement.totals.billAdjustment)],
    ["Base-rate history unavailable", `${decimal(input.statement.totals.missingBaseRateLitres)} L`],
    ["Litres without a saved applied rate", `${decimal(input.statement.totals.missingRateLitres)} L`],
    ["Bills paid by period end", pdfMoney(input.statement.totals.paid)],
    ["Outstanding by period end", pdfMoney(input.statement.totals.outstanding)],
  ];
  const summaryStartY = y + 4 > pageHeight - PDF_FOOTER_RESERVE_MM - 4 ? (pdf.addPage(), drawPageHeader()) : y;
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7); pdf.setTextColor(87, 99, 91);
  pdf.text("Company slip ka net amount asal bill hai. Partial-range, overlapping slips, ya missing applied rate ka comparison nahi dikhaya gaya.", 14, summaryStartY + 2);
  autoTable(pdf, {
    startY: summaryStartY + 5,
    head: [["Summary", "Kul"]],
    body: totalRows,
    theme: "grid",
    styles: { font: "NotoSans", fontSize: 8, cellPadding: 1.5, lineColor: [226, 229, 223], lineWidth: 0.15 },
    headStyles: { fillColor: [29, 70, 38], textColor: [255, 255, 255], font: "NotoSans", fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 120 }, 1: { cellWidth: 135, halign: "right" } },
    margin: { top: tableTop, left: 14, right: 14, bottom: PDF_FOOTER_RESERVE_MM },
    willDrawPage: () => { drawPageHeader(); },
    didParseCell: (cell) => {
      if (cell.section === "body" && cell.row.index === totalRows.length - 1) {
        cell.cell.styles.fillColor = [230, 238, 231]; cell.cell.styles.fontStyle = "bold";
      }
    },
  });
  addFooters(pdf, input.customer.name, developerLogo, developerQr, trackingUrl, printedAt);
  return new Uint8Array(pdf.output("arraybuffer"));
}

export async function buildKhataMilkReceiptPdf(farm: FarmSettings, customerName: string, receipt: KhataMilkReceipt) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const trackingUrl = pdfTrackingUrl("customer-receipt");
  const printedAt = formatPdfPrintTimestamp();
  const [, logo, developerLogo, developerQr] = await Promise.all([installPdfFonts(pdf), loadPdfLogo(), loadPdfDeveloperLogo(), loadPdfDeveloperQr(trackingUrl)]);
  pdf.setProperties({ title: `${customerName} - Doodh ki Khata raseed` });
  let y = drawHeader(pdf, farm, "Doodh ki Khata raseed", logo);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(10);
  const details = [
    `Raseed number: ${receipt.id}`,
    `Customer: ${customerName}`,
    `Sale: ${formatDay(receipt.sale_date)} | ${decimal(receipt.litres)} L | ${textMoney(receipt.rate)}/L`,
    ...(receipt.payment_date ? [`Wusooli: ${formatDay(receipt.payment_date)} | ${receipt.method === "bank" ? "Bank" : "Cash"}`] : []),
    khataSaleStatus[receipt.status],
  ];
  for (const detail of details) { y = drawWrappedText(pdf, detail, 14, y, 182, 5.5) + 2; }
  for (const [label, value] of khataReceiptAmounts(receipt)) {
    pdf.text(label, 14, y);
    pdf.text(textMoney(value), 196, y, { align: "right" });
    y += 8;
  }
  addFooters(pdf, customerName, developerLogo, developerQr, trackingUrl, printedAt);
  return new Uint8Array(pdf.output("arraybuffer"));
}

export async function buildPaymentReceiptPdf(input: {
  farm: FarmSettings; customer: Customer; payment: Payment;
  snapshot?: PaymentReceiptSnapshot | null;
  dayEntries?: StatementLine[];
}): Promise<Uint8Array<ArrayBuffer>> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const trackingUrl = pdfTrackingUrl("customer-receipt");
  const printedAt = formatPdfPrintTimestamp();
  const [, logo, developerLogo, developerQr] = await Promise.all([installPdfFonts(pdf), loadPdfLogo(), loadPdfDeveloperLogo(), loadPdfDeveloperQr(trackingUrl)]);
  pdf.setProperties({ title: `${input.customer.name} - wusooli receipt` });
  let y = drawHeader(pdf, input.farm, "Wusooli ki receipt", logo);
  pdf.setFont("NotoSans", "normal"); pdf.setFontSize(10);
  y = drawWrappedText(pdf, `Customer: ${input.customer.name}`, 14, y, 182, 5.5) + 2;
  if (input.customer.phone) y = drawWrappedText(pdf, `Customer phone: ${input.customer.phone}`, 14, y, 182, 5.5) + 2;
  y = drawWrappedText(pdf, `Wusooli ki tareekh: ${formatDay(input.payment.payment_date)}`, 14, y, 182, 5.5) + 2;
  y = drawWrappedText(pdf, `Tareeqa: ${input.payment.method ?? "Darj nahi"}`, 14, y, 182, 5.5) + 6;
  pdf.setFillColor(235, 246, 236); pdf.roundedRect(14, y, 182, 27, 3, 3, "F");
  pdf.setTextColor(37, 94, 53); pdf.setFont("NotoSans", "bold"); pdf.setFontSize(12);
  pdf.text("Mili hui raqam", 20, y + 10);
  pdf.setFontSize(20); pdf.text(`Rs ${decimal(numeric(input.payment.amount))}`, 190, y + 18, { align: "right" });
  y += 39; pdf.setTextColor(32, 42, 36); pdf.setFont("NotoSans", "normal"); pdf.setFontSize(9);
  pdf.text(`Receipt reference: ${input.payment.id}`, 14, y); y += 10;
  if (input.snapshot && input.payment.revision === 1) {
    const { before_balance: before, after_balance: after } = input.snapshot;
    const lines: [string, number][] = [
      ["Purana baqi", Math.max(before, 0)], ["Purana advance", Math.max(-before, 0)],
      ["Naya baqi", Math.max(after, 0)], ["Baqi advance", Math.max(-after, 0)],
    ];
    for (const [label, value] of lines) {
      pdf.text(label, 14, y);
      pdf.text(textMoney(value), 196, y, { align: "right" });
      y += 7;
    }
    pdf.text(after < 0 ? "Advance jama" : after > 0 ? "Kuch raqam mili" : "Baqi poora ada", 14, y);
    y += 8;
  } else if (input.snapshot) {
    pdf.text(`Durust shuda raseed | Purani wusooli ${textMoney(input.snapshot.amount)} | ${formatDay(input.snapshot.payment_date)}`, 14, y);
    y += 8;
  }
  if (input.dayEntries?.length) {
    pdf.text("Wusooli ki tareekh ka darj shuda doodh", 14, y);
    autoTable(pdf, {
      startY: y + 4, margin: { top: 37, left: 14, right: 14, bottom: PDF_FOOTER_RESERVE_MM },
      head: [["Tareekh", "Tafseel", "Doodh (L)", "Raqam (Rs)"]],
      body: input.dayEntries.map((line) => [line.date, line.detail, decimal(line.litres ?? 0), pdfMoney(line.charge)]),
      styles: { font: "NotoSans", fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [29, 70, 38] },
    });
    y = ((pdf as Pdf & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8;
  }
  if (y > pdf.internal.pageSize.getHeight() - PDF_FOOTER_RESERVE_MM - 18) {
    pdf.addPage();
    y = drawHeader(pdf, input.farm, "Wusooli ki receipt", logo);
  }
  pdf.setFontSize(9);
  pdf.text("Wusooli ki tasdeeq receipt number ke mutabiq hai.", 14, y);
  if (input.farm.whatsapp_footer) pdf.text(pdf.splitTextToSize(input.farm.whatsapp_footer, 180), 14, y + 8);
  addFooters(pdf, input.customer.name, developerLogo, developerQr, trackingUrl, printedAt);
  return new Uint8Array(pdf.output("arraybuffer"));
}

/** Native share can attach the PDF on supported phones; fallback opens its preview first. */
export async function shareCustomerPdf(filename: string, bytes: Uint8Array<ArrayBuffer>, title: string, message: string): Promise<"shared" | "downloaded" | "previewed" | "cancelled" | "retry"> {
  const blob = new Blob([bytes], { type: "application/pdf" });
  let file: File | null = null;
  if (typeof File !== "undefined" && typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function") {
    try {
      const candidate = new File([blob], filename, { type: "application/pdf" });
      if (navigator.canShare({ files: [candidate] })) file = candidate;
    } catch { /* Treat a failed capability check like an unsupported file share. */ }
  }
  if (file) {
    try { await navigator.share({ files: [file], title, text: message }); return "shared"; }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // A slow PDF build can exhaust the click's transient activation. A second tap
      // can share the already-built file without waiting for generation again.
      if (error instanceof DOMException && error.name === "NotAllowedError") return "retry";
      // Browser share can fail when WhatsApp is unavailable; keep the PDF usable.
    }
  }
  return downloadBlob(filename, blob) ? "previewed" : "downloaded";
}
