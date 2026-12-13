"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Body, PageHeader } from "./ui";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { SaveErrorDialog } from "./SaveErrorDialog";
import { WorkerCard } from "./WorkerCard";
import { WorkerFormDrawer } from "./WorkerFormDrawer";
import { deleteWorkerPermanently } from "@/lib/worker-profile";
import {
  loadWorkerAccess,
  loadWorkerPrivate,
  loadWorkers,
  saveWorker,
  saveWorkerPrivate,
  setWorkerRetired,
  type Worker,
  type WorkerFields,
} from "@/lib/workers";
import { replaceWorkerPhoto, uploadWorkerIdCard } from "@/lib/worker-photos";
import { todayPK } from "@/lib/dates";
import { money } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import { refreshFarmViews } from "@/lib/query-refresh";

export default function FarmWorkers() {
  const router = useRouter();
  const query = useQuery({
    queryKey: ["workers"],
    queryFn: loadWorkers,
    staleTime: 15_000,
  });
  const access = useQuery({
    queryKey: ["worker-access"],
    queryFn: loadWorkerAccess,
    staleTime: 15_000,
  });
  const client = useQueryClient();
  const [retired, setRetired] = useState(false);
  const [filter, setFilter] = useState<"all" | "super" | "normal">("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Worker | null | undefined>(undefined);
  const [confirming, setConfirming] = useState<Worker | null>(null);
  const [deleting, setDeleting] = useState<Worker | null>(null);
  const [deleteName, setDeleteName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saving = useRef(false);
  const today = todayPK();
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["workers"] }),
      refreshFarmViews(client, "salary"),
    ]);
  };
  if (!query.data)
    return (
      <>
        <PageHeader title="Workers" sub="Mulazmeen load ho rahe hain" />
        <Body>
          <p role={query.error ? "alert" : "status"}>
            {query.error
              ? friendlyError(query.error)
              : "Workers load ho rahe hain…"}
          </p>
        </Body>
      </>
    );
  const linked = new Map(
    (access.data ?? []).map((member) => [member.staff_id, member]),
  );
  const visible = query.data.workers.filter((worker) =>
    retired ? !worker.active : worker.active,
  );
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const workers = visible
    .filter(
      (worker) =>
        (filter === "all" ||
          (filter === "super"
            ? linked.get(worker.id)?.is_active
            : !linked.get(worker.id)?.is_active)) &&
        (!normalizedSearch ||
          `${worker.name} ${worker.phone ?? ""} ${worker.role ?? ""} W${worker.staff_no} W-${String(worker.staff_no).padStart(4, "0")}`
            .toLocaleLowerCase()
            .includes(normalizedSearch)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const retiredCount = query.data.workers.filter(
    (worker) => !worker.active,
  ).length;
  const monthlySalary = visible.reduce(
    (total, worker) => total + (worker.monthly_salary ?? 0),
    0,
  );
  const save = async (
    fields: WorkerFields,
    privateFields: {
      cnic: string | null;
      front: File | null;
      back: File | null;
    } | null,
    photo: File | null,
  ) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    let saved: Worker | null = null;
    try {
      saved = await saveWorker(
        editing?.id ?? crypto.randomUUID(),
        fields,
        editing?.updated_at,
      );
      let photoWarning = false;
      if (privateFields) {
        const current = editing ? await loadWorkerPrivate(editing.id) : null;
        const front = privateFields.front
          ? await uploadWorkerIdCard(saved.id, "front", privateFields.front)
          : (current?.cnic_front_path ?? null);
        const back = privateFields.back
          ? await uploadWorkerIdCard(saved.id, "back", privateFields.back)
          : (current?.cnic_back_path ?? null);
        await saveWorkerPrivate(saved.id, {
          cnic: privateFields.cnic,
          cnic_front_path: front,
          cnic_back_path: back,
        });
      }
      if (photo) {
        try {
          await replaceWorkerPhoto(saved, photo);
        } catch {
          photoWarning = true;
        }
      }
      await refresh();
      setEditing(undefined);
      setNotice(
        photoWarning
          ? "Mulazim save ho gaya, lekin tasveer upload nahi hui. Edit se dobara try karein."
          : "Mulazim save ho gaya.",
      );
    } catch (issue) {
      if (saved && !editing) {
        await refresh();
        setEditing(saved);
        setError(
          "Mulazim save ho gaya, lekin CNIC tasveer save nahi hui. Neeche edit form mein tasveer dobara chunein aur Save karein.",
        );
      } else setError(friendlyError(issue));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const changeRetirement = async () => {
    if (!confirming || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await setWorkerRetired(confirming, confirming.active, today);
      await refresh();
      setConfirming(null);
      setNotice(
        confirming.active
          ? "Mulazim retire ho gaya. Salary ka purana record mehfooz hai."
          : "Mulazim wapas kaam par aa gaya.",
      );
    } catch (issue) {
      setError(friendlyError(issue));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const deleteWorker = async () => {
    if (!deleting || deleteName !== deleting.name || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await deleteWorkerPermanently(deleting.id, deleteName);
      await refresh();
      setDeleting(null);
      setDeleteName("");
      setNotice("Mulazim aur us ka purana record permanently delete ho gaya.");
    } catch (issue) {
      setError(friendlyError(issue));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Workers"
        sub={`${workers.length} kaam par`}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setRetired(!retired)}
              className="min-h-11 rounded-xl border border-line bg-paper px-4 font-semibold"
            >
              {retired ? "Kaam par" : "Retired"}
              {!retired && retiredCount > 0 && (
                <span className="ml-2 rounded-full bg-ground px-2 py-0.5 text-xs">
                  {retiredCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white"
            >
              ＋ Naya mulazim
            </button>
          </div>
        }
      />
      <Body>
        {notice && (
          <p
            role="status"
            className="mb-4 rounded-xl bg-berseem-soft px-4 py-3 text-sm text-berseem-deep"
          >
            {notice}
          </p>
        )}
        {error && (
          <SaveErrorDialog error={error} onClose={() => setError("")} />
        )}
        {!retired && (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <section className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-sm text-muted">Kaam par mulazim</p>
                <strong className="mt-1 block text-2xl">
                  {visible.length}
                </strong>
              </section>
              <section className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-sm text-muted">Super workers</p>
                <strong className="mt-1 block text-2xl">
                  {
                    visible.filter((worker) => linked.get(worker.id)?.is_active)
                      .length
                  }
                </strong>
              </section>
              <section className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-sm text-muted">Mahana tankhwah</p>
                <strong className="mt-1 block text-2xl">
                  {money(monthlySalary)}
                </strong>
                <p className="mt-1 text-xs text-muted">
                  Owner ki set ki hui raqam
                </p>
              </section>
            </div>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <label className="sr-only" htmlFor="worker-search">
                Mulazim dhoondein
              </label>
              <input
                id="worker-search"
                value={search}
                onChange={(event) => setSearch(event.target.value.slice(0, 80))}
                placeholder="Naam, phone ya kaam se dhoondein"
                className="min-h-11 w-full rounded-xl border border-line bg-paper px-4 sm:max-w-sm"
              />
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["all", "Sab"],
                    ["super", "⭐ Super workers"],
                    ["normal", "Mulazim"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setFilter(value)}
                    className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${filter === value ? "border-berseem bg-berseem text-white" : "border-line bg-paper"}`}
                  >
                    {label} ·{" "}
                    {value === "all"
                      ? visible.length
                      : value === "super"
                        ? visible.filter(
                            (worker) => linked.get(worker.id)?.is_active,
                          ).length
                        : visible.filter(
                            (worker) => !linked.get(worker.id)?.is_active,
                          ).length}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {workers.length ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {workers.map((worker) => (
              <WorkerCard
                key={worker.id}
                worker={worker}
                superWorker={linked.get(worker.id)}
                retired={!worker.active}
                onOpen={() => router.push(`/workers/profile/?id=${worker.id}`)}
                onEdit={() => setEditing(worker)}
                onRetire={() => setConfirming(worker)}
                onDelete={worker.active ? undefined : () => setDeleting(worker)}
              />
            ))}
          </div>
        ) : (
          <section className="rounded-2xl border border-dashed border-line bg-paper p-10 text-center">
            <p className="font-semibold">Abhi koi mulazim nahi</p>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="mt-4 min-h-11 rounded-xl bg-berseem px-4 font-bold text-white"
            >
              ＋ Naya mulazim
            </button>
          </section>
        )}
      </Body>
      {editing !== undefined && (
        <WorkerFormDrawer
          worker={editing}
          owner={query.data.isTrueOwner}
          today={today}
          busy={busy}
          onCancel={() => setEditing(undefined)}
          onSave={save}
        />
      )}
      {confirming && (
        <ConfirmActionDialog
          title={
            confirming.active
              ? "Mulazim retire karein?"
              : "Mulazim wapas laayein?"
          }
          message={
            confirming.active
              ? `${confirming.name} ka purana salary aur expense record delete nahi hoga.`
              : `${confirming.name} dobara active workers mein nazar aayega.`
          }
          confirmLabel={confirming.active ? "Retire karein" : "Wapis laayein"}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => void changeRetirement()}
        />
      )}
      {deleting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/70 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Worker permanently delete"
            className="w-full max-w-md rounded-2xl bg-paper p-5 shadow-xl"
          >
            <h2 className="font-display text-xl font-bold text-udhaar">
              {deleting.name} ko permanently delete karein?
            </h2>
            <p className="mt-3 text-sm text-muted">
              Salary, loan, payment aur private record hamesha ke liye delete
              honge. Real worker ke liye Retire use karein.
            </p>
            <label className="mt-4 block text-sm font-semibold">
              Tasdeeq ke liye naam likhein
              <input
                autoFocus
                value={deleteName}
                onChange={(event) => setDeleteName(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-line bg-paper px-3"
                placeholder={deleting.name}
              />
            </label>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDeleting(null);
                  setDeleteName("");
                }}
                className="min-h-11 flex-1 rounded-xl border border-line font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || deleteName !== deleting.name}
                onClick={() => void deleteWorker()}
                className="min-h-11 flex-1 rounded-xl bg-udhaar px-3 font-bold text-white disabled:opacity-50"
              >
                {busy ? "Delete ho raha hai…" : "Delete karein"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
