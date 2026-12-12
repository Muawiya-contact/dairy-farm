/** Load the same supplied PNG mark used by the installed app icon. */
import {
  CODING_MOVES_CONTACT_EMAIL,
  CODING_MOVES_CONTACT_PHONE,
  CODING_MOVES_CONTACT_PHONE_URL,
  CODING_MOVES_CONTACT_URL,
  CODING_MOVES_DEVELOPER_CREDIT,
  CODING_MOVES_DISPLAY_URL,
  CODING_MOVES_URL,
} from "./coding-moves";
import { getFarmLogoData } from "./settings";

export const PDF_ACKNOWLEDGEMENT = "Yeh report app mein darj records se tayyar hui hai.";

/** PDF timestamps use a fixed Pakistan timezone so exported copies agree across devices. */
export function formatPdfPrintTimestamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-PK", {
    timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: true,
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("day")} ${value("month")} ${value("year")}, ${value("hour")}:${value("minute")} ${value("dayPeriod").toUpperCase()} PKT`;
}

let logoData: Promise<Uint8Array<ArrayBuffer>> | null = null;
let savedFarmLogoData: string | null | undefined;
let farmLogoFormat: "JPEG" | "PNG" = "PNG";
let developerLogoData: Promise<Uint8Array<ArrayBuffer>> | null = null;
const developerQrData = new Map<string, Promise<string>>();

export { CODING_MOVES_URL, CODING_MOVES_DEVELOPER_CREDIT as PDF_DEVELOPER_CREDIT };

type Pdf = InstanceType<typeof import("jspdf").jsPDF>;

export type PdfFooterInput = {
  leftLabel: string;
  page: number;
  pageCount: number;
  margin: number;
  developerLogo: Uint8Array<ArrayBuffer>;
  developerQr: string;
  trackingUrl: string;
  printedAt: string;
};

export function pdfFooterMetadataLine(input: Pick<PdfFooterInput, "leftLabel" | "page" | "pageCount" | "printedAt">): string {
  return `Page ${input.page}/${input.pageCount} · ${PDF_ACKNOWLEDGEMENT}`;
}

export function fitPdfFooterMetadataLine(
  input: Pick<PdfFooterInput, "leftLabel" | "page" | "pageCount" | "printedAt">,
  maxWidth: number,
  measureWidth: (text: string) => number,
): string {
  const candidates = [
    pdfFooterMetadataLine(input),
    `Page ${input.page}/${input.pageCount}`,
    PDF_ACKNOWLEDGEMENT,
  ];
  return candidates.find((candidate) => measureWidth(candidate) <= maxWidth) ?? candidates[candidates.length - 1];
}

function drawPdfPhoneIcon(pdf: Pdf, x: number, y: number, size: number): void {
  const px = (value: number) => x + value * size / 24;
  const py = (value: number) => y + value * size / 24;
  pdf.setDrawColor(29, 94, 53);
  pdf.setLineWidth(0.3);
  pdf.path([
    { op: "m", c: [px(5.2), py(3)] },
    { op: "c", c: [px(4), py(3), px(3), py(4), px(3), py(5)] },
    { op: "c", c: [px(3), py(14), px(10), py(21), px(19), py(21)] },
    { op: "c", c: [px(20), py(21), px(21), py(20), px(21), py(19)] },
    { op: "l", c: [px(21), py(17)] },
    { op: "c", c: [px(21), py(16.4), px(20.6), py(16), px(20), py(15.8)] },
    { op: "l", c: [px(17), py(14.5)] },
    { op: "c", c: [px(16.4), py(14.3), px(15.8), py(14.5), px(15.4), py(15)] },
    { op: "l", c: [px(14.5), py(16.5)] },
    { op: "c", c: [px(12), py(15), px(9), py(12), px(7.5), py(9.5)] },
    { op: "l", c: [px(9.5), py(7.5)] },
    { op: "c", c: [px(10), py(7), px(10.2), py(6), px(9.8), py(5.5)] },
    { op: "l", c: [px(8.2), py(3.5)] },
    { op: "c", c: [px(7.6), py(3), px(6), py(3), px(5.2), py(3)] },
    { op: "h" },
  ]).stroke();
}

function drawPdfEmailIcon(pdf: Pdf, x: number, y: number, size: number): void {
  pdf.setDrawColor(29, 94, 53);
  pdf.setLineWidth(0.3);
  pdf.rect(x, y, size, size * 0.72, "S");
  pdf.line(x, y, x + size / 2, y + size * 0.36);
  pdf.line(x + size, y, x + size / 2, y + size * 0.36);
}

/** Draw a consistent, large-target website link and separate email/QR links. */
export function addPdfDocumentFooter(pdf: Pdf, input: PdfFooterInput): void {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const ruleY = pageHeight - 33.2;
  const qrSize = 18.7;
  const qrX = pageWidth - input.margin - 21.45;
  const dividerX = qrX - 4;
  const brandX = dividerX - 60;
  const textX = brandX + 12.75;
  const urlY = pageHeight - 24.7;
  const brandLineY = pageHeight - 19.3;
  const emailY = pageHeight - 14.5;
  const phoneBaseline = pageHeight - 10.25;
  const contactFontSize = 9;
  const iconSize = 3.3;
  const contactTextX = textX + 4.5;

  pdf.setDrawColor(222, 227, 220);
  pdf.setLineWidth(0.25);
  pdf.line(input.margin + 2.6, ruleY, pageWidth - input.margin - 1.5, ruleY);
  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(8.2);
  pdf.setTextColor(83, 95, 86);
  const metadataMaxWidth = brandX - input.margin - 5;
  const metadata = fitPdfFooterMetadataLine(input, metadataMaxWidth, (text) => pdf.getTextWidth(text));
  pdf.text(metadata, input.margin + 2.6, pageHeight - 20.9);
  pdf.text(`Print: ${input.printedAt}`, input.margin + 2.6, pageHeight - 16.5);

  pdf.addImage(input.developerLogo, "PNG", brandX + 0.65, pageHeight - 29.7, 10.4, 11.2);
  pdf.setFont("NotoSans", "bold");
  pdf.setFontSize(12.15);
  pdf.setTextColor(29, 94, 53);
  pdf.text(CODING_MOVES_DISPLAY_URL, textX, urlY);
  const urlWidth = pdf.getTextWidth(CODING_MOVES_DISPLAY_URL);
  pdf.setDrawColor(29, 94, 53);
  pdf.setLineWidth(0.2);
  pdf.line(textX, urlY + 0.7, textX + urlWidth, urlY + 0.7);
  const websiteHitWidth = Math.min(dividerX - brandX - 3, 10 + Math.max(urlWidth, pdf.getTextWidth(CODING_MOVES_DEVELOPER_CREDIT)) + 4);
  pdf.link(brandX, pageHeight - 29, websiteHitWidth, 6, { url: input.trackingUrl });

  pdf.setFont("NotoSans", "normal");
  pdf.setFontSize(7.7);
  pdf.setTextColor(75, 86, 77);
  pdf.text(CODING_MOVES_DEVELOPER_CREDIT, textX, brandLineY);

  pdf.setFontSize(contactFontSize);
  drawPdfEmailIcon(pdf, textX, emailY - 2.3, iconSize);
  pdf.textWithLink(CODING_MOVES_CONTACT_EMAIL, contactTextX, emailY, { url: CODING_MOVES_CONTACT_URL });

  drawPdfPhoneIcon(pdf, textX, phoneBaseline - 3.1, iconSize);
  pdf.textWithLink(CODING_MOVES_CONTACT_PHONE, contactTextX, phoneBaseline, { url: CODING_MOVES_CONTACT_PHONE_URL });

  pdf.setDrawColor(222, 227, 220);
  pdf.setLineWidth(0.25);
  pdf.line(dividerX, pageHeight - 28.5, dividerX, pageHeight - 9.7);
  pdf.addImage(input.developerQr, "PNG", qrX, pageHeight - 28.7, qrSize, qrSize);
  pdf.link(qrX, pageHeight - 28.7, qrSize, qrSize, { url: input.trackingUrl });
}

/**
 * Keep the referral credit small and linked: farm records remain the document's
 * focus, while a shared PDF still leads a prospective client to the developer.
 */
export function addPdfDeveloperCredit(pdf: Pdf, y: number, pageWidth: number): void {
  pdf.setFontSize(7);
  pdf.setTextColor(90, 100, 93);
  const credit = `${CODING_MOVES_DEVELOPER_CREDIT} · ${CODING_MOVES_DISPLAY_URL}`;
  const width = pdf.getTextWidth(credit);
  pdf.textWithLink(credit, (pageWidth - width) / 2, y, { url: CODING_MOVES_URL });
}

/** Keep the public email in a PDF, where a shared document can bring a new enquiry. */
export function addPdfDeveloperEmail(pdf: Pdf, y: number, pageWidth: number): void {
  const prefix = "Email: ";
  pdf.setFontSize(6);
  pdf.setTextColor(90, 100, 93);
  const width = pdf.getTextWidth(`${prefix}${CODING_MOVES_CONTACT_EMAIL}`);
  const x = (pageWidth - width) / 2;
  pdf.text(prefix, x, y);
  pdf.textWithLink(CODING_MOVES_CONTACT_EMAIL, x + pdf.getTextWidth(prefix), y, { url: CODING_MOVES_CONTACT_URL });
}

/** Draw the official Coding Moves Services mark beside the shared-document credit. */
export function addPdfDeveloperMark(pdf: Pdf, logo: Uint8Array<ArrayBuffer>, right: number, top: number, light = false): void {
  const size = 12;
  const x = right - size;
  pdf.addImage(logo, "PNG", x, top, size, size);
  pdf.setFontSize(7);
  pdf.setTextColor(light ? 255 : 90, light ? 255 : 100, light ? 255 : 93);
  pdf.text(CODING_MOVES_DEVELOPER_CREDIT, right - 15, top + 4, { align: "right" });
  pdf.setFontSize(6);
  pdf.textWithLink(CODING_MOVES_DISPLAY_URL, right - 15, top + 8, { align: "right", url: CODING_MOVES_URL });
}

/** A small, printable QR code lets a shared record lead back to the developer site. */
export function addPdfDeveloperQr(pdf: Pdf, qrData: string, x: number, y: number, size = 10): void {
  pdf.addImage(qrData, "PNG", x, y, size, size);
}

/** The browser uses the matching SVG. jsPDF needs this small raster rendition. */
export function loadPdfDeveloperLogo(): Promise<Uint8Array<ArrayBuffer>> {
  if (!developerLogoData) {
    developerLogoData = fetch("/brand/coding-moves-services.png").then(async (response) => {
      if (!response.ok) throw new Error("Coding Moves ka logo load nahi hua.");
      return new Uint8Array(await response.arrayBuffer());
    }).catch((error) => {
      developerLogoData = null;
      throw error;
    });
  }
  return developerLogoData;
}

/** Generate locally: no farm data or document content is sent to a QR service. */
export function pdfTrackingUrl(reportSlug: string): string {
  return `${CODING_MOVES_URL}?utm_source=dairy-app&utm_medium=pdf&utm_campaign=${encodeURIComponent(reportSlug)}`;
}

export function loadPdfDeveloperQr(url = CODING_MOVES_URL): Promise<string> {
  const cached = developerQrData.get(url);
  if (cached) return cached;
  const created = import("qrcode").then(({ toDataURL }) => toDataURL(url, {
      errorCorrectionLevel: "M", margin: 1, width: 160,
      color: { dark: "#1d5633", light: "#ffffff" },
    })).catch((error) => {
      developerQrData.delete(url);
      throw error;
    });
  developerQrData.set(url, created);
  return created;
}

export function loadPdfLogo(): Promise<Uint8Array<ArrayBuffer>> {
  if (!logoData) {
    logoData = (async () => {
      if (savedFarmLogoData === undefined) {
        try {
          savedFarmLogoData = await getFarmLogoData();
        } catch { /* Older staging schemas use the built-in farm mark. */ }
      }
      if (savedFarmLogoData) {
        farmLogoFormat = "JPEG";
        const encoded = savedFarmLogoData.slice(savedFarmLogoData.indexOf(",") + 1);
        const binary = atob(encoded);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        return bytes;
      }
      farmLogoFormat = "PNG";
      const response = await fetch("/brand/icon-192.png");
      if (!response.ok) throw new Error("PDF ka logo load nahi hua.");
      return new Uint8Array(await response.arrayBuffer());
    })().catch((error) => {
      logoData = null;
      throw error;
    });
  }
  return logoData;
}

export function getPdfLogoFormat(): "JPEG" | "PNG" { return farmLogoFormat; }

export function setFarmPdfLogo(data: string | null): void {
  savedFarmLogoData = data;
  logoData = null;
}
