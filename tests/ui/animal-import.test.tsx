import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AnimalImportSection } from "@/components/AnimalImportSection";
import { ImportPreviewSection } from "@/components/ImportPreviewSection";
import { ANIMAL_IMPORT_COLUMNS, ANIMAL_IMPORT_MAX_BYTES, reviewAnimalImportRows } from "@/lib/animal-import";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => mocks }));

function query(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "order", "limit", "range", "eq"]) builder[method] = vi.fn(() => builder);
  builder.then = (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
  return builder;
}

function renderImport() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><AnimalImportSection /></QueryClientProvider>);
}

function csvRow(tag: string, sex: string) {
  const values: Record<string, string> = {
    tag, species: "cow", sex, category: "cow", source: "gift", arrival_date: "2026-01-01",
  };
  return ANIMAL_IMPORT_COLUMNS.map((field) => values[field] ?? "").join(",");
}

beforeEach(() => {
  sessionStorage.removeItem("dairy.animal-import.pending.v1");
  mocks.from.mockImplementation((table: string) => query({ data: table === "animals" ? [] : [], error: null }));
  mocks.rpc.mockResolvedValue({ data: {
    run_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", import_no: 3, row_count: 4,
    imported_count: 3, skipped_count: 1, already_imported: false,
  }, error: null });
});

it("supports the complete browser-only review, inline correction, confirm, and save path", async () => {
  const user = userEvent.setup();
  renderImport();
  const csv = [ANIMAL_IMPORT_COLUMNS.join(","), csvRow("A-1", "female"), csvRow("A-1", "female"), csvRow("A-3", "unknown"), csvRow("A-4", "unknown")].join("\r\n");
  const file = new File([csv], "synthetic-animals.csv", { type: "text/csv" });
  fireEvent.change(screen.getByTestId("animal-import-file"), { target: { files: [file] } });

  await user.click(await screen.findByRole("button", { name: "Columns milayein" }));
  expect(screen.getByRole("heading", { name: "Columns milayein" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Jaanch par jaayein" }));
  expect(await screen.findByText("2", { selector: "strong" })).toBeInTheDocument();
  expect(screen.getAllByText("Dohra tag").length).toBeGreaterThan(1);
  expect(screen.getAllByText("Baaki profile values dekhein")).toHaveLength(4);

  const duplicateRow = screen.getByText("Row 3").closest<HTMLElement>('[role="listitem"]')!;
  await user.click(within(duplicateRow).getByText("Row ko inline durust karein"));
  const tagInput = within(duplicateRow).getByRole("textbox", { name: "Row 3 Tag durust karein" });
  await user.clear(tagInput); await user.type(tagInput, "A-2");
  const badRow = screen.getByText("Row 4").closest<HTMLElement>('[role="listitem"]')!;
  await user.click(within(badRow).getByText("Row ko inline durust karein"));
  const sexInput = within(badRow).getByRole("textbox", { name: "Row 4 Jins durust karein" });
  await user.clear(sexInput); await user.type(sexInput, "female");
  const skippedRow = screen.getByText("Row 5").closest('[role="listitem"]');
  expect(skippedRow).not.toBeNull();
  await user.click(within(skippedRow as HTMLElement).getByRole("button", { name: "Is row ko chhorein" }));
  const rowFilter = screen.getByRole("combobox", { name: "Rows filter" });
  await user.selectOptions(rowFilter, "ready");
  expect(screen.queryByText("Row 5")).not.toBeInTheDocument();
  await user.selectOptions(rowFilter, "all");
  expect(screen.getByText("Chhori hui")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Aagay: 3 janwar ki tasdeeq" })).toBeEnabled();

  await user.click(screen.getByRole("button", { name: "Aagay: 3 janwar ki tasdeeq" }));
  await user.click(await screen.findByRole("checkbox", { name: /Main samajhta\/samajhti hoon/ }));
  mocks.rpc.mockRejectedValueOnce({ message: "REQUEST_TIMEOUT" });
  const retry = { finish: undefined as (() => void) | undefined };
  mocks.rpc.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => { retry.finish = resolve; });
    return { data: {
      run_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", import_no: 3, row_count: 4,
      imported_count: 3, skipped_count: 1, already_imported: false,
    }, error: null };
  });
  await user.click(screen.getByRole("button", { name: "3 janwar import karein" }));
  expect(await screen.findByText(/Request mein zyada waqt lag raha hai/)).toBeInTheDocument();
  const pending = JSON.parse(sessionStorage.getItem("dairy.animal-import.pending.v1") ?? "null") as { id: string; hash: string };
  expect(pending).toMatchObject({ hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
  await user.click(screen.getByRole("button", { name: "3 janwar import karein" }));
  await waitFor(() => expect(retry.finish).toBeDefined());
  expect(screen.getByRole("button", { name: "Save ho raha hai…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Jaanch par wapas" })).toBeDisabled();
  retry.finish?.();
  expect(await screen.findByText(/Import mukammal · IMP-0003/)).toBeInTheDocument();
  expect(mocks.rpc).toHaveBeenCalledWith("import_animals", expect.objectContaining({ p_skipped_count: 1 }));
  expect(mocks.rpc.mock.calls[0][1].p_request_id).toBe(mocks.rpc.mock.calls[1][1].p_request_id);
  expect(sessionStorage.getItem("dairy.animal-import.pending.v1")).toBeNull();
  expect(screen.getByRole("link", { name: "Herd dekhein" })).toHaveAttribute("href", expect.stringContaining("recentlyCreatedTag=A-1"));
});

it("clears a previously parsed file when the replacement exceeds the file limit", async () => {
  const user = userEvent.setup();
  renderImport();
  const csv = [ANIMAL_IMPORT_COLUMNS.join(","), csvRow("A-1", "female")].join("\r\n");
  const validFile = new File([csv], "synthetic-animals.csv", { type: "text/csv" });
  fireEvent.change(screen.getByTestId("animal-import-file"), { target: { files: [validFile] } });
  await user.click(await screen.findByRole("button", { name: "Columns milayein" }));
  await user.click(screen.getByRole("button", { name: "Wapas" }));

  const oversizedFile = new File([new Uint8Array(ANIMAL_IMPORT_MAX_BYTES + 1)], "oversized.csv", { type: "text/csv" });
  fireEvent.change(screen.getByTestId("animal-import-file"), { target: { files: [oversizedFile] } });
  expect(await screen.findByRole("alert")).toHaveTextContent("File 2 MB se chhoti rakhein.");
  expect(screen.queryByRole("button", { name: "Columns milayein" })).not.toBeInTheDocument();
  expect(screen.queryByText("synthetic-animals.csv")).not.toBeInTheDocument();
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("warns before leaving a draft and releases the guard after cancellation", async () => {
  const originalConfirm = Object.getOwnPropertyDescriptor(window, "confirm");
  const confirm = vi.fn(() => false);
  Object.defineProperty(window, "confirm", { configurable: true, writable: true, value: confirm });
  try {
    renderImport();
    const csv = [ANIMAL_IMPORT_COLUMNS.join(","), csvRow("A-1", "female")].join("\r\n");
    fireEvent.change(screen.getByTestId("animal-import-file"), { target: { files: [new File([csv], "draft.csv", { type: "text/csv" })] } });
    await screen.findByRole("button", { name: "Columns milayein" });
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    const link = document.createElement("a");
    link.href = "/janwar/";
    document.body.appendChild(link);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Import adhoora hai"));
    link.remove();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Import cancel karein" }));
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    expect(mocks.rpc).not.toHaveBeenCalled();
  } finally {
    if (originalConfirm) Object.defineProperty(window, "confirm", originalConfirm);
    else Reflect.deleteProperty(window, "confirm");
  }
});

it("keeps the separate Customers / Accounts preview limited to non-writing preview", async () => {
  render(<ImportPreviewSection />);
  expect(screen.getByRole("heading", { name: "Naya data import" })).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("combobox", { name: "Data ki qism" }));
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Customers", "Accounts"]);
  expect(screen.getByText(/preview flow records ko save nahi karta/)).toBeInTheDocument();
});

it("waits for large-file validation and preserves inline edits while the worker rechecks", async () => {
  const workers: FakeWorker[] = [];
  class FakeWorker {
    onmessage?: (event: { data: ReturnType<typeof reviewAnimalImportRows> }) => void;
    input?: Parameters<typeof reviewAnimalImportRows>;
    constructor() { workers.push(this); }
    postMessage(input: Parameters<typeof reviewAnimalImportRows>) { this.input = input; }
    terminate() {}
    finish() { if (this.input) this.onmessage?.({ data: reviewAnimalImportRows(...this.input) }); }
  }
  vi.stubGlobal("Worker", FakeWorker);
  try {
    renderImport();
    const csv = [ANIMAL_IMPORT_COLUMNS.join(","), ...Array.from({ length: 250 }, (_, i) => csvRow("A-" + i, "female"))].join("\r\n");
    fireEvent.change(screen.getByTestId("animal-import-file"), { target: { files: [new File([csv], "large.csv", { type: "text/csv" })] } });
    fireEvent.click(await screen.findByRole("button", { name: "Columns milayein" }));
    fireEvent.click(screen.getByRole("button", { name: "Jaanch par jaayein" }));
    await waitFor(() => expect(workers.at(-1)?.input).toBeDefined());
    expect(screen.getByText("Bari file ki rows check ho rahi hain…")).toBeInTheDocument();
    act(() => workers.at(-1)?.finish());
    expect(await screen.findByRole("button", { name: "Aagay: 250 janwar ki tasdeeq" })).toBeEnabled();
    const row = screen.getByText("Row 2").closest<HTMLElement>('[role="listitem"]')!;
    const tag = within(row).getByRole("textbox", { name: "Row 2 Tag durust karein" });
    fireEvent.change(tag, { target: { value: "EDITED" } });
    expect(tag).toHaveValue("EDITED");
    await waitFor(() => expect(workers.at(-1)?.input?.[0][0].cells[0]).toBe("EDITED"));
    expect(screen.getByRole("button", { name: /Aagay:/ })).toBeDisabled();
    act(() => workers.at(-1)?.finish());
    expect(await screen.findByRole("button", { name: "Aagay: 250 janwar ki tasdeeq" })).toBeEnabled();
  } finally { vi.unstubAllGlobals(); }
});
