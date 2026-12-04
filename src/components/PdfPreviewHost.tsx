"use client";

import { useEffect, useRef, useState } from "react";
import { downloadBlobImmediately } from "@/lib/export-data";

type PdfPreviewRequest = { filename: string; blob: Blob };
type ActivePreview = PdfPreviewRequest & { url: string };

export default function PdfPreviewHost() {
  const [preview, setPreview] = useState<ActivePreview | null>(null);
  const activeUrl = useRef<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const isOpen = preview !== null;

  useEffect(() => {
    const openPreview = (event: Event) => {
      const request = (event as CustomEvent<PdfPreviewRequest>).detail;
      if (!request?.blob || request.blob.type.split(";")[0]?.trim().toLowerCase() !== "application/pdf") return;

      let url: string;
      try { url = URL.createObjectURL(request.blob); }
      catch { return; }
      event.preventDefault();
      if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
      activeUrl.current = url;
      setPreview({ ...request, url });
    };

    window.addEventListener("dairy:pdf-preview", openPreview);
    return () => {
      window.removeEventListener("dairy:pdf-preview", openPreview);
      if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
      activeUrl.current = null;
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    if (!dialog.open) dialog.showModal();
    closeRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [isOpen]);

  const closePreview = () => {
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
    activeUrl.current = null;
    setPreview(null);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="pdf-preview-title"
      aria-describedby="pdf-preview-help"
      onCancel={(event) => { event.preventDefault(); closePreview(); }}
      onClose={() => { if (activeUrl.current) closePreview(); }}
      onClick={(event) => { if (event.target === event.currentTarget) closePreview(); }}
      className="m-auto h-[min(94dvh,60rem)] w-[min(96vw,80rem)] max-w-none overflow-hidden rounded-2xl border border-line bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/60"
    >
      {preview && <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id="pdf-preview-title" className="font-display text-lg font-bold">PDF preview</h2>
            <p className="truncate text-sm text-muted" title={preview.filename}>{preview.filename}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <a href={preview.url} target="_blank" rel="noreferrer" className="hidden min-h-11 items-center rounded-xl border border-line px-3 text-sm font-semibold sm:inline-flex">Naye tab mein kholein</a>
            <button type="button" onClick={() => downloadBlobImmediately(preview.filename, preview.blob)} className="min-h-11 rounded-xl bg-berseem px-4 text-sm font-semibold text-white">PDF download karein</button>
            <button ref={closeRef} type="button" onClick={closePreview} aria-label="PDF preview band karein" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-xl" title="Band karein">×</button>
          </div>
        </header>
        <p id="pdf-preview-help" className="shrink-0 px-4 py-2 text-sm text-muted sm:px-5">Download se pehle report dekh lein. Agar preview na dikhe to PDF naye tab mein kholein.</p>
        <iframe src={preview.url} title={`${preview.filename} PDF preview`} className="min-h-0 w-full flex-1 bg-white" />
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-4 py-2 sm:hidden">
          <a href={preview.url} target="_blank" rel="noreferrer" className="min-h-11 inline-flex items-center text-sm font-semibold text-berseem">Naye tab mein kholein</a>
          <button type="button" onClick={closePreview} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold">Band karein</button>
        </div>
      </div>}
    </dialog>
  );
}
