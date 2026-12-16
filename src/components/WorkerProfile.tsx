"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Body, PageHeader, Panel } from "./ui";
import { WorkerFormDrawer } from "./WorkerFormDrawer";
import { FormValidationDialog } from "./FormValidationDialog";
import { WorkerPortrait } from "./WorkerCard";
import {
  deleteWorkerPermanently,
  loadWorkerPaymentOptions,
  loadWorkerProfile,
  recordWorkerMoney,
  recordWorkerSalary,
  type WorkerPaymentKind,
  type WorkerSummary,
} from "@/lib/worker-profile";
import {
  loadWorkerAccess,
  saveWorker,
  setWorkerRetired,
  type Worker,
  type WorkerFields,
  type WorkerPrivate,
} from "@/lib/workers";
import Link from "next/link";
import { todayPK, formatDay, formatMonth } from "@/lib/dates";
import { money } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import { refreshFarmViews } from "@/lib/query-refresh";
import { getSettings } from "@/lib/settings";
import {
  buildWorkerCardPdf,
  buildWorkerEmploymentPdf,
  buildWorkerStatementPdf,
  workerCardFilename,
  workerProfileFilename,
  buildWorkerLetterPdf,
  issueWorkerDocument,
  loadWorkerDocumentIssues,
  loadWorkerEmploymentPeriods,
} from "@/lib/worker-documents";
import { sharePdfFile } from "@/lib/pdf-share";
import { downloadBlob } from "@/lib/export-data";
import {
  replaceWorkerPhoto,
  signedWorkerIdCardUrl,
} from "@/lib/worker-photos";

const labels: Record<string, string> = {
  salary: "Salary Payment",
  loan: "Advance / Loan",
  loan_cash_repayment: "Loan Repayment",
  loan_salary_deduction: "Salary se loan cut",
  deduction: "Deduction",
  bonus: "Bonus",
};
const chips: Record<string, string> = {
  salary: "bg-berseem-soft text-berseem-deep",
  loan: "bg-udhaar-soft text-udhaar",
  loan_cash_repayment: "bg-neel-soft text-neel",
  loan_salary_deduction: "bg-neel-soft text-neel",
  deduction: "bg-haldi-soft text-haldi-ink",
  bonus: "bg-[#eee3f3] text-[#65417d]",
};
const input =
  "mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3";

export function WorkerProfileFromSearch() {
  const id = useSearchParams().get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id))
    return (
      <>
        <PageHeader title="Worker profile" back="/workers/" />
        <Body>
          <p role="alert">Sahi mulazim chunein.</p>
        </Body>
      </>
    );
  return <WorkerProfile id={id} />;
}

export default function WorkerProfile({ id }: { id: string }) {
  const today = todayPK(),
    month = today.slice(0, 7),
    client = useQueryClient(),
    router = useRouter();
  const [tab, setTab] = useState<"salary" | "transactions">("salary");
  const [filter, setFilter] = useState<"all" | "month" | "year">("all");
  const [details, setDetails] = useState(false);
  const [editing, setEditing] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteName, setDeleteName] = useState("");
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [exportDialog, setExportDialog] = useState(false);
  const [documentBusy, setDocumentBusy] = useState<"profile" | "letter" | "card" | null>(null);
  const documentExportLock = useRef(false);
  const documentRequestIds = useRef<Partial<Record<"profile" | "letter" | "card", string>>>({});
  const [issueLimit, setIssueLimit] = useState(10);
  const [notice, setNotice] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const profile = useQuery({
    queryKey: ["worker-profile", id],
    queryFn: () => loadWorkerProfile(id, month),
  });
  const access = useQuery({
    queryKey: ["worker-access"],
    queryFn: loadWorkerAccess,
  });
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: getSettings,
    staleTime: 60_000,
  });
  const options = useQuery({
    queryKey: ["worker-payment-options", id, month],
    enabled: !!profile.data,
    queryFn: () => loadWorkerPaymentOptions(id, month),
  });
  const documentIssues = useQuery({
    queryKey: ["worker-document-issues", id, issueLimit],
    enabled: !!profile.data?.isOwner,
    queryFn: () => loadWorkerDocumentIssues(id, 0, issueLimit),
  });
  const servicePeriods = useQuery({
    queryKey: ["worker-employment-periods", id],
    enabled: !!profile.data?.isOwner,
    queryFn: () => loadWorkerEmploymentPeriods(id),
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["worker-profile", id] }),
      client.invalidateQueries({ queryKey: ["worker-payment-options", id] }),
      client.invalidateQueries({ queryKey: ["workers"] }),
      refreshFarmViews(client, "salary"),
    ]);
  };
  const rows = useMemo(
    () =>
      (profile.data?.transactions ?? [])
        .filter(
          (row) =>
            filter === "all" ||
            (filter === "month" && row.entry_date.startsWith(month)) ||
            (filter === "year" && row.entry_date.startsWith(today.slice(0, 4))),
        )
        .sort(
          (a, b) =>
            b.entry_date.localeCompare(a.entry_date) ||
            b.created_at.localeCompare(a.created_at),
        ),
    [profile.data?.transactions, filter, month, today],
  );
  if (!profile.data)
    return (
      <>
        <PageHeader title="Worker profile" back="/workers/" />
        <Body>
          <p role={profile.error ? "alert" : "status"}>
            {profile.error
              ? friendlyError(profile.error)
              : "Profile load ho raha hai…"}
          </p>
        </Body>
      </>
    );
  const { worker, summary, isOwner } = profile.data;
  const login = access.data?.find((member) => member.staff_id === worker.id);
  const printStatement = async () => {
    if (!settings.data || pdfBusy) return;
    setPdfBusy(true);
    try {
      const bytes = await buildWorkerStatementPdf({
        farm: settings.data,
        worker,
        rows,
        filter,
      });
      const safeWorkerName =
        worker.name
          .replace(/[^a-z0-9]+/gi, "-")
          .replace(/^-|-$/g, "")
          .toLowerCase() || "statement";
      const outcome = await sharePdfFile(
        `worker-${safeWorkerName}-salary-statement.pdf`,
        bytes,
        `${worker.name} salary statement`,
        "Worker salary statement",
      );
      setNotice(
        outcome === "shared"
          ? "Worker receipt share ho gayi."
          : "Worker receipt PDF tayyar hai. Download ya print karein.",
      );
    } catch (error) {
      setProblems([friendlyError(error)]);
    } finally {
      setPdfBusy(false);
    }
  };
  const exportWorkerDocument = async (
    kind: "profile" | "letter" | "card",
    action: "preview" | "share",
    note?: string,
  ) => {
    if (!settings.data || documentExportLock.current || !isOwner) return;
    documentExportLock.current = true;
    setDocumentBusy(kind);
    try {
      if (kind === "card" && !worker.active) throw new Error("WORKER_CARD_RETIRED");
      const docType = kind === "profile" ? "profile" : kind;
      const requestId = documentRequestIds.current[kind] ?? crypto.randomUUID();
      documentRequestIds.current[kind] = requestId;
      const ref = await issueWorkerDocument(worker.id, docType, kind === "letter" ? note : undefined, requestId);
      const periods = servicePeriods.data ?? [{ started_on: worker.joined_on, ended_on: worker.active ? null : worker.retired_on }];
      const bytes = kind === "profile"
        ? await buildWorkerEmploymentPdf({ farm: settings.data, worker, today, ref, periods })
        : kind === "letter"
          ? await buildWorkerLetterPdf({ farm: settings.data, worker, today, ref, periods })
          : await buildWorkerCardPdf({ farm: settings.data, worker, today, ref, periods });
      const filename = kind === "profile" ? workerProfileFilename(worker) : kind === "letter"
        ? `${worker.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "worker"}-W${String(worker.staff_no).padStart(4, "0")}-letter.pdf`
        : workerCardFilename(worker);
      const title = kind === "profile" ? `${worker.name} employment profile` : kind === "letter" ? `${worker.name} service letter` : `${worker.name} worker card`;
      const outcome = action === "share"
        ? await sharePdfFile(filename, bytes, title, title)
        : downloadBlob(filename, new Blob([bytes], { type: "application/pdf" }))
          ? "previewed"
          : "downloaded";
      setExportDialog(false);
      delete documentRequestIds.current[kind];
      await client.invalidateQueries({ queryKey: ["worker-document-issues", id] });
      setNotice(
        outcome === "shared"
          ? `${kind === "profile" ? "Employment profile" : kind === "letter" ? "Worker letter" : "Worker card"} share ho gaya.`
          : outcome === "cancelled"
            ? "Share cancel ho gaya."
            : `${kind === "profile" ? "Employment profile" : kind === "letter" ? "Worker letter" : "Worker card"} PDF tayyar hai. Dekhein, print karein ya share karein.`,
      );
    } catch (error) {
      setProblems([friendlyError(error)]);
    } finally {
      documentExportLock.current = false;
      setDocumentBusy(null);
    }
  };
  const saveEdit = async (fields: WorkerFields, photo: File | null) => {
    setBusy(true);
    try {
      const saved = await saveWorker(worker.id, fields, worker.updated_at);
      let photoWarning = false;
      if (photo) {
        try {
          await replaceWorkerPhoto(saved, photo);
        } catch {
          photoWarning = true;
        }
      }
      await refresh();
      setEditing(false);
      setNotice(
        photoWarning
          ? "Mulazim ki maloomat save ho gayi, lekin tasveer upload nahi hui. Edit se dobara try karein."
          : "Mulazim ki maloomat save ho gayi.",
      );
    } catch (error) {
      setProblems([friendlyError(error)]);
    } finally {
      setBusy(false);
    }
  };
  const retire = async () => {
    setBusy(true);
    try {
      await setWorkerRetired(worker, true, today);
      await refresh();
      setRetiring(false);
      setNotice("Mulazim retire ho gaya. Profile aur Letter ab bhi download ho sakte hain; card band. Purana hisaab mehfooz hai.");
    } catch (error) {
      setProblems([friendlyError(error)]);
    } finally {
      setBusy(false);
    }
  };
  const deleteWorker = async () => {
    if (deleteName !== worker.name) return;
    setBusy(true);
    try {
      await deleteWorkerPermanently(worker.id, deleteName);
      router.push("/workers/");
    } catch (error) {
      setProblems([friendlyError(error)]);
    } finally {
      setBusy(false);
    }
  };
  const savePayment = async (payload: PaymentPayload) => {
    setBusy(true);
    try {
      if (payload.kind === "salary")
        await recordWorkerSalary({
          id: crypto.randomUUID(),
          staff: worker,
          month,
          date: payload.date,
          accountId: payload.accountId!,
          amount: payload.amount,
          note: payload.note,
          options: options.data!,
        });
      else
        await recordWorkerMoney({
          id: crypto.randomUUID(),
          staffId: worker.id,
          kind: payload.kind,
          amount: payload.amount,
          date: payload.date,
          accountId: payload.accountId,
          salaryMonth: payload.salaryMonth,
          note: payload.note,
        });
      await refresh();
      setNotice("Worker ki entry save ho gayi.");
    } catch (error) {
      setProblems([friendlyError(error)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        back="/workers/"
        action={
          <div className="hidden gap-2 lg:flex">
            <Link
              href="/settings/#team"
              className="min-h-11 rounded-xl border border-line bg-paper px-3 py-2 font-semibold"
            >
              {login?.is_active ? "⭐ App access" : "App access"}
            </Link>
            <button
              onClick={() => setDetails(true)}
              className="min-h-11 rounded-xl border border-line bg-paper px-3 font-semibold"
            >
              ◉ Details dekhein
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => setExportDialog(true)}
                className="min-h-11 rounded-xl border border-berseem bg-paper px-3 font-semibold text-berseem-deep"
              >
                ⇩ Export worker
              </button>
            )}
            <button
              onClick={() => setEditing(true)}
              disabled={!worker.active}
              className="min-h-11 rounded-xl border border-line bg-paper px-3 font-semibold disabled:opacity-50"
            >
              ✎ Edit Details
            </button>
            <button
              onClick={() => setRetiring(true)}
              className="min-h-11 rounded-xl border border-red-200 bg-paper px-3 font-semibold text-udhaar"
            >
              ▣ {worker.active ? "Retire Worker" : "Retirement"}
            </button>
          </div>
        }
      />
      <Body className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="min-w-0">
          <div className="mb-3 grid grid-cols-2 gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setDetails(true)}
              className="min-h-11 rounded-xl border border-line bg-paper px-3 text-sm font-semibold"
            >
              ◉ Details
            </button>
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={!worker.active}
              className="min-h-11 rounded-xl border border-line bg-paper px-3 text-sm font-semibold disabled:opacity-50"
            >
              ✎ Edit
            </button>
            <Link
              href="/settings/#team"
              className="min-h-11 rounded-xl border border-line bg-paper px-3 py-3 text-center text-sm font-semibold"
            >
              {login?.is_active ? "⭐ App access" : "App access"}
            </Link>
            {isOwner && (
              <button
                type="button"
                onClick={() => setExportDialog(true)}
                className="col-span-2 min-h-11 rounded-xl border border-berseem bg-paper px-3 text-sm font-semibold text-berseem-deep"
              >
                ⇩ Export worker profile / card
              </button>
            )}
            <button
              type="button"
              onClick={() => setRetiring(true)}
              className="min-h-11 rounded-xl border border-red-200 bg-paper px-3 text-sm font-semibold text-udhaar"
            >
              ▣ {worker.active ? "Retire" : "Retirement"}
            </button>
          </div>
          {notice && (
            <p
              role="status"
              className="mb-3 rounded-xl bg-berseem-soft px-4 py-3 text-sm text-berseem-deep"
            >
              {notice}
            </p>
          )}
          <Panel className="mb-4">
            <div className="flex items-center gap-4">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-line bg-berseem-soft">
                <WorkerPortrait worker={worker} />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-2xl font-bold leading-tight">
                  {worker.name}
                </h1>
                <p className="mt-1 text-sm font-bold text-berseem-deep">Worker ID: W-{String(worker.staff_no).padStart(4, "0")}</p>
                <p className="mt-0.5 text-sm text-muted">
                  {worker.role ?? "Mulazim"}
                  {login?.is_active && (
                    <span className="ml-2 rounded-full bg-haldi-soft px-2 py-1 text-xs font-bold text-haldi-ink">
                      ⭐ Super worker
                    </span>
                  )}
                  {login && !login.is_active && (
                    <span className="ml-2 rounded-full bg-ground px-2 py-1 text-xs font-bold">
                      Login band
                    </span>
                  )}
                </p>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
                  <span>☎ {worker.phone ?? "—"}</span>
                  {worker.email && <span>✉ {worker.email}</span>}
                  <span>▣ Joined {formatDay(worker.joined_on)}</span>
                  {worker.address && <span>⌂ {worker.address}</span>}
                </div>
              </div>
            </div>
          </Panel>
          {isOwner && (
            <Panel className="mb-4">
              <h2 className="font-semibold">Jaari kiye gaye documents</h2>
              {documentIssues.isLoading ? <p className="mt-2 text-sm text-muted">Record load ho rahe hain…</p>
                : documentIssues.error ? <p role="alert" className="mt-2 text-sm text-udhaar">Document history load nahi hui. {friendlyError(documentIssues.error)}</p>
                  : documentIssues.data?.length ? <>
                    <ul className="mt-2 divide-y divide-line">
                      {documentIssues.data.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="font-semibold">{item.doc_type === "profile" ? "Profile" : item.doc_type === "letter" ? "Letter" : "Card"} · {item.ref_no}</span>
                        <span className="text-muted">{formatDay(item.issued_on)} · Malik{item.note ? ` · Note: ${item.note}` : ""}</span>
                      </li>)}
                    </ul>
                    {documentIssues.data.length === issueLimit && <button type="button" onClick={() => setIssueLimit((count) => count + 10)} className="mt-2 min-h-10 rounded-lg border border-line px-3 text-sm font-semibold">Purane records dekhein</button>}
                  </> : <p className="mt-2 text-sm text-muted">Abhi koi document issue nahi hua.</p>}
            </Panel>
          )}
          <div className="flex items-center justify-between border-b border-line">
            <div className="flex gap-4">
              <button
                onClick={() => setTab("salary")}
                className={`min-h-11 border-b-2 px-2 font-semibold ${tab === "salary" ? "border-berseem text-berseem-deep" : "border-transparent text-muted"}`}
              >
                ▣ Salary
              </button>
              <button
                onClick={() => setTab("transactions")}
                className={`min-h-11 border-b-2 px-2 font-semibold ${tab === "transactions" ? "border-berseem text-berseem-deep" : "border-transparent text-muted"}`}
              >
                ☷ Transactions
              </button>
            </div>
            {tab === "salary" && (
              <button
                type="button"
                onClick={() => void printStatement()}
                disabled={!settings.data || pdfBusy}
                className="min-h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold disabled:opacity-50"
              >
                {pdfBusy ? "PDF tayyar ho rahi hai…" : "Print / Share receipt"}
              </button>
            )}
          </div>
          {tab === "salary" && (
            <div className="my-4 grid gap-3 md:grid-cols-3">
              <Summary
                title="Monthly Salary"
                value={summary.monthly_salary}
                note={`Fixed · ${formatMonth(`${month}-01`)} se`}
              />
              <Summary
                title="Outstanding Loan"
                value={summary.outstanding_loan}
                note={`Liya ${money(summary.loan_taken)} · Wapis ${money(summary.loan_repaid)}`}
                tone="red"
              />
              <Summary
                title={`Salary Due · ${formatMonth(`${month}-01`)}`}
                value={summary.salary_remaining}
                note={`Salary ${money(summary.salary_due)} · Paid ${money(summary.salary_paid)} · Remaining ${money(summary.salary_remaining)}`}
                tone={summary.salary_status === "paid" ? "green" : "yellow"}
              />
            </div>
          )}
          <Panel>
            <div className="mb-3 flex items-center justify-between gap-3">
              <select
                aria-label="Transaction filter"
                value={filter}
                onChange={(event) =>
                  setFilter(event.target.value as "all" | "month" | "year")
                }
                className="min-h-10 rounded-xl border border-line bg-paper px-3 text-sm font-semibold"
              >
                <option value="all">Filter: All</option>
                <option value="month">This month</option>
                <option value="year">This year</option>
              </select>
              <span className="text-xs text-muted">
                {rows.length} entries · newest pehle
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr className="border-y border-line bg-ground text-left text-xs text-muted">
                    {(tab === "salary"
                      ? [
                          "Date",
                          "Type",
                          "Description",
                          "Fixed Salary",
                          "Amount",
                          "Account",
                          "Status",
                        ]
                      : ["Date", "Type", "Description", "Account", "Amount"]
                    ).map((heading) => (
                      <th key={heading} className="px-3 py-3">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={`${row.entry_type}:${row.ref_id}`}
                      className="border-b border-line"
                    >
                      <td className="px-3 py-3">{formatDay(row.entry_date)}</td>
                      <td className="px-3 py-3">
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-semibold ${chips[row.entry_type] ?? "bg-ground"}`}
                        >
                          {labels[row.entry_type] ?? row.entry_type}
                        </span>
                      </td>
                      <td className="px-3 py-3">{row.description}</td>
                      {tab === "salary" && (
                        <td className="px-3 py-3">
                          {row.fixed_salary == null
                            ? "—"
                            : money(row.fixed_salary)}
                        </td>
                      )}
                      <td className="px-3 py-3 font-semibold">
                        {money(row.amount)}
                      </td>
                      <td className="px-3 py-3">{row.account_name ?? "—"}</td>
                      {tab === "salary" && (
                        <td className="px-3 py-3">
                          {row.entry_type === "salary" &&
                            (summary.salary_status === "paid"
                              ? "✓ Paid"
                              : `Partial · ${money(summary.salary_remaining)} due`)}
                        </td>
                      )}
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td
                        colSpan={tab === "salary" ? 7 : 5}
                        className="p-5 text-center text-muted"
                      >
                        Is muddat mein koi entry nahi
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </section>
        <PaymentPanel
          worker={worker}
          summary={summary}
          accounts={options.data?.accounts ?? []}
          busy={busy || options.isLoading}
          onSave={savePayment}
        />
      </Body>
      {details && (
        <Details
          worker={worker}
          privateRecord={profile.data.privateRecord}
          onClose={() => setDetails(false)}
        />
      )}
      {exportDialog && (
        <WorkerExportDialog
          active={worker.active}
          busy={documentBusy}
          missingOwnerDetails={!settings.data?.owner_name?.trim() || !settings.data?.contact_phone?.trim()}
          onClose={() => setExportDialog(false)}
          onExport={(kind, action, note) => void exportWorkerDocument(kind, action, note)}
        />
      )}
      {editing && (
        <WorkerFormDrawer
          worker={worker}
          owner={false}
          today={today}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSave={(fields, _privateFields, photo) =>
            void saveEdit(fields, photo)
          }
        />
      )}
      {retiring && (
        <RetirementDialog
          worker={worker}
          summary={summary}
          busy={busy}
          onCancel={() => setRetiring(false)}
          onRetire={() => void retire()}
          onDelete={() => {
            setRetiring(false);
            setDeleting(true);
          }}
        />
      )}
      {deleting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Worker permanently delete"
            className="w-full max-w-md rounded-2xl bg-paper p-5 shadow-xl"
          >
            <h2 className="font-display text-xl font-bold text-udhaar">
              {worker.name} ko permanently delete karein?
            </h2>
            <p className="mt-3 text-sm text-muted">
              Salary, loan, payment aur private record hamesha ke liye delete
              honge. Galla aur reports ke totals badal jayenge. Real worker ke
              liye Retire use karein.
            </p>
            <label className="mt-4 block text-sm font-semibold">
              Tasdeeq ke liye naam likhein
              <input
                autoFocus
                value={deleteName}
                onChange={(event) => setDeleteName(event.target.value)}
                className={input}
                placeholder={worker.name}
              />
            </label>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setDeleting(false);
                  setDeleteName("");
                }}
                className="min-h-11 flex-1 rounded-xl border border-line font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || deleteName !== worker.name}
                onClick={() => void deleteWorker()}
                className="min-h-11 flex-1 rounded-xl bg-udhaar px-3 font-bold text-white disabled:opacity-50"
              >
                {busy ? "Delete ho raha hai…" : "Delete karein"}
              </button>
            </div>
          </section>
        </div>
      )}
      {problems.length > 0 && (
        <FormValidationDialog
          title="Worker entry save nahi hui"
          problems={problems}
          onClose={() => setProblems([])}
        />
      )}
    </>
  );
}

type PaymentPayload = {
  kind: WorkerPaymentKind;
  amount: number;
  date: string;
  accountId: string | null;
  salaryMonth: string | null;
  note: string | null;
};
function RetirementDialog({
  worker,
  summary,
  busy,
  onCancel,
  onRetire,
  onDelete,
}: {
  worker: Worker;
  summary: WorkerSummary;
  busy: boolean;
  onCancel: () => void;
  onRetire: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Worker retirement"
        className="w-full max-w-md rounded-2xl bg-paper p-5 shadow-xl"
      >
        <h2 className="font-display text-xl font-bold">
          {worker.name} ki retirement
        </h2>
        <p className="mt-3 text-sm text-muted">
          {worker.active
            ? `Retire karne se worker ki nayi salary aur app access band ho jayegi. Outstanding loan ${money(summary.outstanding_loan)} aur iss mahine ka due ${money(summary.salary_remaining)} profile par mehfooz rahega.`
            : "Yeh worker pehle se retired hai. Purana hisaab sirf record ke liye mehfooz hai."}
        </p>
        {worker.active && (
          <button
            type="button"
            disabled={busy}
            onClick={onRetire}
            className="mt-5 min-h-11 w-full rounded-xl bg-udhaar px-3 font-bold text-white disabled:opacity-50"
          >
            {busy ? "Retire ho raha hai…" : "Retire Worker"}
          </button>
        )}
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-sm font-semibold text-udhaar">Permanent delete</p>
          <p className="mt-1 text-xs text-muted">
            Sirf ghalat test ya duplicate worker ke liye. Worker, salary, loan,
            payments aur private CNIC record hamesha ke liye delete honge.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={onDelete}
            className="mt-3 min-h-11 w-full rounded-xl border border-udhaar bg-paper px-3 font-semibold text-udhaar disabled:opacity-50"
          >
            Delete all worker data…
          </button>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="mt-3 min-h-11 w-full rounded-xl border border-line font-semibold"
        >
          Cancel
        </button>
      </section>
    </div>
  );
}
function PaymentPanel({
  worker,
  summary,
  accounts,
  busy,
  onSave,
}: {
  worker: Worker;
  summary: { outstanding_loan: number; salary_remaining: number };
  accounts: { id: string; name: string }[];
  busy: boolean;
  onSave: (payload: PaymentPayload) => Promise<void>;
}) {
  const today = todayPK(),
    month = today.slice(0, 7);
  const [kind, setKind] = useState<WorkerPaymentKind>("salary");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [account, setAccount] = useState("");
  const [note, setNote] = useState("");
  const [salaryCut, setSalaryCut] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const effective =
    kind === "loan_cash_repayment" && salaryCut
      ? "loan_salary_deduction"
      : kind;
  const needsAccount =
    effective === "salary" ||
    effective === "loan" ||
    effective === "loan_cash_repayment" ||
    effective === "bonus";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const number = Number(amount),
      issues: string[] = [];
    if (!/^\d+$/.test(amount) || number <= 0)
      issues.push("Raqam poore Rs mein 0 se zyada likhein.");
    if (date > today) issues.push("Aaj se aage ki tareekh nahi ho sakti.");
    if (needsAccount && !account) issues.push("Account chunein.");
    if ((effective === "loan" || effective === "deduction") && !note.trim())
      issues.push("Is entry ki wajah likhein.");
    if (
      (effective === "loan_cash_repayment" ||
        effective === "loan_salary_deduction") &&
      number > summary.outstanding_loan
    )
      issues.push("Outstanding loan se zyada repayment nahi ho sakti.");
    if (
      (effective === "deduction" ||
        effective === "loan_salary_deduction" ||
        effective === "salary") &&
      number > summary.salary_remaining
    )
      issues.push("Baqi salary se zyada amount nahi ho sakta.");
    if (issues.length) return setErrors(issues);
    await onSave({
      kind: effective,
      amount: number,
      date,
      accountId: needsAccount ? account : null,
      salaryMonth:
        effective === "deduction" || effective === "loan_salary_deduction"
          ? `${month}-01`
          : null,
      note: note.trim() || null,
    });
    setAmount("");
    setNote("");
  };
  return (
    <Panel title="Issue Payment" className="h-fit">
      <form noValidate onSubmit={(event) => void submit(event)}>
        <label className="text-sm font-semibold">
          Transaction Type
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as WorkerPaymentKind);
              setSalaryCut(false);
            }}
            className={input}
          >
            <option value="salary">▣ Salary</option>
            <option value="loan">◌ Advance / Loan</option>
            <option value="loan_cash_repayment">↑ Loan Repayment</option>
            <option value="deduction">⊖ Deduction</option>
            <option value="bonus">♛ Bonus</option>
          </select>
        </label>
        {kind === "loan_cash_repayment" && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSalaryCut(false)}
              className={`rounded-xl border p-2 text-left text-xs ${!salaryCut ? "border-berseem bg-berseem-soft" : "border-line"}`}
            >
              <b>Cash repayment</b>
              <br />
              Worker paisa wapis de
            </button>
            <button
              type="button"
              onClick={() => setSalaryCut(true)}
              className={`rounded-xl border p-2 text-left text-xs ${salaryCut ? "border-berseem bg-berseem-soft" : "border-line"}`}
            >
              <b>Salary se deduct</b>
              <br />
              Aglay salary se kaatein
            </button>
          </div>
        )}
        <div className="mt-3 rounded-xl bg-ground p-3 text-sm">
          <span>
            {effective.includes("repayment")
              ? "Outstanding loan"
              : "Salary due"}
          </span>
          <b className="float-right">
            {money(
              effective.includes("repayment")
                ? summary.outstanding_loan
                : summary.salary_remaining,
            )}
          </b>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">
            Amount
            <input
              value={amount}
              onChange={(event) =>
                setAmount(event.target.value.replace(/\D/g, ""))
              }
              inputMode="numeric"
              placeholder="Rs 5,000"
              className={input}
            />
          </label>
          <label className="text-sm font-semibold">
            Date
            <input
              value={date}
              onChange={(event) => setDate(event.target.value)}
              type="date"
              max={today}
              className={input}
            />
          </label>
        </div>
        {needsAccount && (
          <label className="mt-3 block text-sm font-semibold">
            Account
            <select
              value={account}
              onChange={(event) => setAccount(event.target.value)}
              className={input}
            >
              <option value="">Account chunein</option>
              {accounts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="mt-3 block text-sm font-semibold">
          {effective === "loan" || effective === "deduction"
            ? "Wajah"
            : "Description"}
          <span className="float-right font-normal text-muted">
            {effective === "loan" || effective === "deduction"
              ? "zaroori"
              : "optional"}
          </span>
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            placeholder="Tafseel"
            className={input}
          />
        </label>
        <button
          disabled={busy || !worker.active}
          className="mt-4 min-h-12 w-full rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50"
        >
          {busy ? "Save ho raha hai…" : "✓ Save entry"}
        </button>
      </form>
      {errors.length > 0 && (
        <FormValidationDialog
          title="Entry save nahi hui"
          problems={errors}
          onClose={() => setErrors([])}
        />
      )}
    </Panel>
  );
}

function WorkerExportDialog({
  active,
  busy,
  missingOwnerDetails,
  onClose,
  onExport,
}: {
  active: boolean;
  busy: "profile" | "letter" | "card" | null;
  missingOwnerDetails: boolean;
  onClose: () => void;
  onExport: (kind: "profile" | "letter" | "card", action: "preview" | "share", note?: string) => void;
}) {
  const [note, setNote] = useState("");
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Export worker documents"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-6xl overflow-y-auto rounded-2xl bg-paper p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold">Export worker document</h2>
            <p className="mt-1 text-sm text-muted">
              Profile/letter ya printable worker card chunein.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy !== null}
            className="min-h-10 min-w-10 rounded-xl border border-line disabled:opacity-50"
            aria-label="Export dialog band karein"
          >
            ×
          </button>
        </div>
        <div className="mt-5 grid grid-cols-1 items-stretch gap-4 md:grid-cols-3">
          <ExportOption
            title="Worker profile"
            text="Tasveer, mustaqil Worker ID, kaam ki muddat, zimmedari aur rabtay ki tafseel. CNIC aur mali maloomat shamil nahi hotin."
            busy={busy === "profile"}
            disabled={busy !== null}
            onPreview={() => onExport("profile", "preview")}
            onShare={() => onExport("profile", "share")}
          />
          <section className="flex h-full flex-col rounded-xl border border-line bg-cream-soft p-4">
            <h3 className="font-semibold">Letter PDF / Tasdeeq naama</h3>
            <p className="mt-2 min-h-16 text-sm text-muted">Naye rozgar, bank ya makan malik ko dikhane ke liye dastakhat wala khat. Hawala number export par milega.</p>
            <label className="mt-2 block text-sm font-medium">Malik ka note (ikhtiyari)
              <textarea value={note} onChange={(event) => setNote(event.target.value.slice(0, 300))} maxLength={300} rows={3} className="mt-1 w-full rounded-xl border border-line bg-paper p-3" placeholder="Apna note yahan likhein" />
            </label>
            <p className="mt-1 text-right text-xs text-muted">{note.length}/300 · Ref: export par milega</p>
            <div className="mt-auto grid gap-2 pt-3">
              <button type="button" disabled={busy !== null} onClick={() => onExport("letter", "preview", note)} className="min-h-11 rounded-xl border border-berseem bg-paper px-3 font-semibold text-berseem-deep disabled:opacity-50">{busy === "letter" ? "PDF tayyar ho rahi hai…" : "Preview / Download Letter"}</button>
              <button type="button" disabled={busy !== null} onClick={() => onExport("letter", "share", note)} className="min-h-11 rounded-xl bg-berseem px-3 font-semibold text-white disabled:opacity-50">Share Letter</button>
            </div>
          </section>
          {active ? <ExportOption
            title="Worker card"
            text="Front/back printable worker card PDF."
            busy={busy === "card"}
            disabled={busy !== null}
            onPreview={() => onExport("card", "preview")}
            onShare={() => onExport("card", "share")}
          /> : <p className="flex h-full items-center rounded-xl bg-ground px-3 py-4 text-sm text-muted">Retired mulazim ka card nahi banta — Profile ya Letter download karein.</p>}
        </div>
        {missingOwnerDetails && <p className="mt-4 rounded-xl bg-haldi-soft px-3 py-2 text-sm text-haldi-ink">Settings mein malik ka naam aur number likhein taa ke letter mukammal ho.</p>}
        <p className="mt-4 rounded-xl bg-haldi-soft px-3 py-2 text-xs text-haldi-ink">
          CNIC, CNIC tasveer, salary aur financial history in files mein shamil nahi hoti.
        </p>
      </section>
    </div>
  );
}

function ExportOption({
  title,
  text,
  busy,
  disabled,
  onPreview,
  onShare,
}: {
  title: string;
  text: string;
  busy: boolean;
  disabled: boolean;
  onPreview: () => void;
  onShare: () => void;
}) {
  return (
    <section className="flex h-full flex-col rounded-xl border border-line bg-cream-soft p-4">
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-2 min-h-16 text-sm text-muted">{text}</p>
      <div className="mt-auto grid gap-2 pt-4">
        <button
          type="button"
          disabled={disabled}
          onClick={onPreview}
          className="min-h-11 rounded-xl border border-berseem bg-paper px-3 font-semibold text-berseem-deep disabled:opacity-50"
        >
          {busy ? "PDF tayyar ho rahi hai…" : "Preview / Print PDF"}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onShare}
          className="min-h-11 rounded-xl bg-berseem px-3 font-semibold text-white disabled:opacity-50"
        >
          Share PDF
        </button>
      </div>
    </section>
  );
}

type WorkerIdentity = Pick<
  WorkerPrivate,
  "cnic" | "cnic_front_path" | "cnic_back_path"
>;

function Details({
  worker,
  privateRecord,
  onClose,
}: {
  worker: Worker;
  privateRecord: WorkerIdentity | null;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Worker details"
        className="w-full max-w-md rounded-2xl bg-paper p-5 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Worker details</h2>
          <button
            onClick={onClose}
            className="min-h-10 min-w-10 rounded-xl border border-line"
          >
            ×
          </button>
        </div>
        <dl className="mt-4 grid gap-3 text-sm">
          <Row label="Naam" value={worker.name} />
          <Row label="Kaam" value={worker.role ?? "Mulazim"} />
          <Row label="Phone" value={worker.phone ?? "—"} />
          <Row label="Email" value={worker.email ?? "—"} />
          <Row label="Joined" value={formatDay(worker.joined_on)} />
          <Row label="Pata" value={worker.address ?? "—"} />
        </dl>
        <IdentityDocuments
          key={`${privateRecord?.cnic_front_path ?? ""}:${privateRecord?.cnic_back_path ?? ""}`}
          record={privateRecord}
        />
      </section>
    </div>
  );
}

function IdentityDocuments({ record }: { record: WorkerIdentity | null }) {
  const [frontUrl, setFrontUrl] = useState<string | null>(null);
  const [backUrl, setBackUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!record?.cnic_front_path && !record?.cnic_back_path) return;
    void Promise.all([
      record.cnic_front_path
        ? signedWorkerIdCardUrl(record.cnic_front_path)
        : Promise.resolve(null),
      record.cnic_back_path
        ? signedWorkerIdCardUrl(record.cnic_back_path)
        : Promise.resolve(null),
    ])
      .then(([front, back]) => {
        if (!active) return;
        setFrontUrl(front);
        setBackUrl(back);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [record?.cnic_front_path, record?.cnic_back_path]);

  if (!record) return null;
  const hasDocuments = Boolean(record.cnic_front_path || record.cnic_back_path);
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="font-semibold">Private CNIC (owner only)</h3>
      <p className="mt-1 text-xs text-muted">
        Yeh documents sirf farm owner dekh sakta hai; worker, list aur PDF mein nahi aate.
      </p>
      {record.cnic && (
        <div className="mt-3">
          <Row label="CNIC number" value={record.cnic} />
        </div>
      )}
      {!hasDocuments ? (
        <p className="mt-3 text-sm text-muted">CNIC tasveer upload nahi ki gayi.</p>
      ) : failed ? (
        <p role="alert" className="mt-3 text-sm text-udhaar">
          CNIC tasveer load nahi hui. Dobara koshish karein.
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <IdentityImage label="Saamne (front)" url={frontUrl} />
          <IdentityImage label="Peeche (back)" url={backUrl} />
        </div>
      )}
    </section>
  );
}

function IdentityImage({ label, url }: { label: string; url: string | null }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-cream-soft">
      <p className="px-3 pt-2 text-xs font-semibold">{label}</p>
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={`${label} CNIC kholo`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={`${label} CNIC`}
            className="mt-2 aspect-[3/2] w-full object-cover"
          />
        </a>
      ) : (
        <p className="flex aspect-[3/2] items-center justify-center px-3 text-center text-xs text-muted">
          Load ho rahi hai…
        </p>
      )}
    </div>
  );
}
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line pb-2">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-semibold">{value}</dd>
    </div>
  );
}
function Summary({
  title,
  value,
  note,
  tone = "green",
}: {
  title: string;
  value: number;
  note: string;
  tone?: "green" | "red" | "yellow";
}) {
  return (
    <section
      className={`rounded-2xl border p-4 ${tone === "red" ? "border-red-200 bg-red-50 text-udhaar" : tone === "yellow" ? "border-amber-200 bg-amber-50" : "border-line bg-paper"}`}
    >
      <p className="text-sm">{title}</p>
      <strong className="mt-1 block text-2xl">{money(value)}</strong>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </section>
  );
}
