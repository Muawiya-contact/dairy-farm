import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import PdfPreviewHost from "@/components/PdfPreviewHost";
import { downloadBlob } from "@/lib/export-data";
import { renderWithQuery } from "./utils";

const pdfMocks = vi.hoisted(() => ({ downloadImmediately: vi.fn() }));
vi.mock("@/lib/export-data", async (original) => ({
  ...(await original<typeof import("@/lib/export-data")>()),
  downloadBlobImmediately: pdfMocks.downloadImmediately,
}));

it("previews a PDF before downloading and releases its temporary URL on close", async () => {
  const user = userEvent.setup();
  const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:pdf-preview");
  const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const consoleError = vi.spyOn(window.console, "error").mockImplementation(() => {});
  const blob = new Blob(["%PDF-test"], { type: "application/pdf" });
  renderWithQuery(<PdfPreviewHost />);

  expect(downloadBlob("milk-report.pdf", blob)).toBe(true);
  const dialog = await screen.findByRole("dialog", { name: "PDF preview" });
  expect(dialog.querySelector("iframe")).toHaveAttribute("src", "blob:pdf-preview");
  expect(screen.getByText(/Download se pehle report dekh lein/)).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "PDF download karein" }));
  expect(pdfMocks.downloadImmediately).toHaveBeenCalledWith("milk-report.pdf", blob);
  await user.click(screen.getByRole("button", { name: "PDF preview band karein" }));
  expect(revokeUrl).toHaveBeenCalledWith("blob:pdf-preview");
  createUrl.mockRestore();
  revokeUrl.mockRestore();
  consoleError.mockRestore();
});

it("downloads the PDF normally when the preview host is not mounted", () => {
  const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:direct-download");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe("report.pdf");
  });
  const blob = new Blob(["%PDF-test"], { type: "application/pdf" });

  expect(downloadBlob("report.pdf", blob)).toBe(false);
  expect(click).toHaveBeenCalledOnce();
  createUrl.mockRestore();
  click.mockRestore();
});
