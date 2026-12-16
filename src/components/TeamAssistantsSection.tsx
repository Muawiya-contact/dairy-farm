"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { hasSuperWorkerPhone, loadWorkers } from "@/lib/workers";
import { assistantPinHelp, isSecureAssistantPin } from "@/lib/assistant-pin";

type TeamMember = {
  id: string;
  staff_id: string;
  name: string;
  phone: string;
  is_active: boolean;
  must_change_pin: boolean;
  last_login_at: string | null;
};
type SharedAccess = {
  permissions: Record<string, boolean>;
  version: number;
  updated_at: string;
};
type OneTimeCredentials = { name: string; phone: string; pin: string };

export const STANDARD_SUPER_WORKER_PERMISSIONS: Record<string, boolean> = {
  "dashboard.view": true,
  "animals.view": true,
  "animals.create": true,
  "animals.edit": true,
  "animals.delete": false,
  "milk.view": true,
  "milk.create": true,
  "milk.edit": false,
  "milk.delete": false,
  "inventory.view": true,
  "inventory.create": false,
  "inventory.edit": false,
  "inventory.delete": false,
  "tasks.view": true,
  "tasks.create": true,
  "tasks.edit": true,
  "tasks.delete": false,
  "workers.view": false,
  "workers.create": false,
  "workers.edit": false,
  "workers.delete": false,
  "customers.view": false,
  "customers.create": false,
  "customers.edit": false,
  "customers.delete": false,
  "galla.view": false,
  "galla.create": false,
  "galla.edit": false,
  "galla.delete": false,
  "expenses.view": false,
  "expenses.create": false,
  "expenses.edit": false,
  "expenses.delete": false,
  "reports.view": false,
  "reports.export": false,
  "settings.view": false,
  "settings.edit": false,
  "team.manage": false,
};
// Plain labels keep every fieldset legend aligned across browsers.
const MODULES = [
  ["animals", "Janwar"],
  ["milk", "Doodh"],
  ["tasks", "Due kaam"],
  ["inventory", "Inventory"],
  ["customers", "Khata"],
  ["galla", "Galla"],
  ["expenses", "Kharcha"],
  ["workers", "Workers"],
  ["reports", "Reports"],
] as const;
export function isOwnerLockedSuperWorkerPermission(
  module: string,
  action: string,
) {
  return (module === "inventory" && action === "create") ||
    (action === "delete" && ["galla", "expenses"].includes(module));
}

/**
 * A module that a worker cannot open must not retain a hidden write grant.
 * Keeping this normalization beside the owner-facing editor makes the visible
 * rule match the RLS rule enforced by Postgres.
 */
export function normalizeSuperWorkerPermissions(
  permissions: Record<string, boolean>,
): Record<string, boolean> {
  const normalized = { ...permissions };
  for (const [module] of MODULES) {
    if (normalized[`${module}.view`] !== true) {
      normalized[`${module}.create`] = false;
      normalized[`${module}.edit`] = false;
      normalized[`${module}.delete`] = false;
    }
  }
  // New inventory item, purchase, usage and adjustment RPCs are owner-only.
  // Inventory edit remains available for audited legacy-batch relabeling.
  normalized["inventory.create"] = false;
  if (normalized["reports.view"] !== true) normalized["reports.export"] = false;
  if (normalized["settings.view"] !== true) normalized["settings.edit"] = false;
  return normalized;
}
const stagingDemoTeam =
  process.env.NEXT_PUBLIC_APP_ENV === "staging" &&
  process.env.NEXT_PUBLIC_REQUIRE_AUTH === "false";
const same = (a: Record<string, boolean>, b: Record<string, boolean>) =>
  Object.keys(STANDARD_SUPER_WORKER_PERMISSIONS).every(
    (key) => a[key] === b[key],
  );
function generatePin() {
  let pin = "";
  do pin = String(1000 + Math.floor(Math.random() * 9000));
  while (!isSecureAssistantPin(pin));
  return pin;
}

export function superWorkerWhatsAppUrl({
  name,
  phone,
  pin,
}: OneTimeCredentials) {
  const recipient = phone.replace(/\D/g, "").replace(/^0/, "92");
  const message = [
    `Assalam-o-Alaikum ${name},`,
    "",
    "Saim Dairy Farm app login details:",
    `Login ID: ${phone}`,
    `Temporary PIN: ${pin}`,
    "",
    "Pehli login par apna PIN zaroor badal lein.",
  ].join("\n");
  return `https://wa.me/${recipient}?text=${encodeURIComponent(message)}`;
}

export function normalizedSuperWorkerPhone(phone: string | null | undefined) {
  return String(phone ?? "")
    .replace(/\D/g, "")
    .replace(/^0/, "92");
}

export function availableSuperWorkers<
  T extends { id: string; active: boolean; phone: string | null },
>(workers: T[], linkedStaffIds: Set<string>) {
  return workers.filter(
    (worker) =>
      worker.active &&
      hasSuperWorkerPhone(worker.phone) &&
      !linkedStaffIds.has(worker.id),
  );
}

async function manage(body: Record<string, unknown>) {
  const request = getSupabase().functions.invoke(
    stagingDemoTeam ? "assistant-demo-admin" : "assistant-admin",
    { body },
  );
  const result = await Promise.race([
    request,
    new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error("REQUEST_TIMEOUT")), 20_000),
    ),
  ]);
  const { data, error } = result;
  if (error) {
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      const payload = await response
        .clone()
        .json()
        .catch(() => null);
      if (
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        typeof payload.error === "string"
      ) {
        throw new Error(payload.error);
      }
    }
    throw error;
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
async function loadTeam(): Promise<TeamMember[]> {
  if (stagingDemoTeam) return (await manage({ action: "list" })).members ?? [];
  const rpc = getSupabase().rpc as unknown as (
    name: string,
  ) => Promise<{ data: unknown; error: Error | null }>;
  const { data, error } = await rpc("team_members_for_admin");
  if (error) throw error;
  return (data ?? []) as TeamMember[];
}
async function loadAccess(): Promise<SharedAccess> {
  const value = (await manage({ action: "get-access" })).access;
  if (!value) throw new Error("Super worker ijazat load nahi hui.");
  return value as SharedAccess;
}

function AccessCard({
  access,
  count,
  refresh,
  onSaved,
}: {
  access: SharedAccess;
  count: number;
  refresh: () => Promise<unknown>;
  onSaved: (message: string) => void;
}) {
  const [draft, setDraft] = useState(access.permissions),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState<"save" | "standard" | null>(null);
  const notice = "";
  const changed = !same(draft, access.permissions);
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await manage({
        action: "set-access",
        permissions: draft,
        expectedVersion: access.version,
      });
      await refresh();
      onSaved("Sab Super workers ki ijazat save ho gayi.");
      setConfirm(null);
    } catch (issue) {
      setError(friendlyError(issue));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-2xl border border-berseem bg-berseem-soft p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-display text-xl font-bold">
            Sab Super workers ki ijazat
          </h4>
          <p className="mt-1 text-sm text-berseem-deep">
            Yeh tabdeeli {count} Super workers par foran lagu hogi.
          </p>
        </div>
        <span className="rounded-full bg-paper px-3 py-1 text-xs font-bold text-berseem-deep">
          Shared rule
        </span>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {MODULES.map(([module, label]) => (
          <section
            key={module}
            className="rounded-xl border border-line bg-paper p-3"
          >
            <h5 className="font-semibold">{label}</h5>
            <div className="mt-2 flex flex-wrap gap-2">
              {["view", "create", "edit", "delete"]
                .filter((action) =>
                  Object.hasOwn(
                    STANDARD_SUPER_WORKER_PERMISSIONS,
                    `${module}.${action}`,
                  ),
                )
                .filter(
                  (action) =>
                    !isOwnerLockedSuperWorkerPermission(module, action),
                )
                .map((action) => {
                  const key = `${module}.${action}`;
                  return (
                    <label
                      key={key}
                      className="flex min-h-11 items-center gap-2 rounded-lg bg-ground px-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={draft[key] === true}
                        disabled={
                          busy ||
                          (action !== "view" && draft[`${module}.view`] !== true)
                        }
                        onChange={(event) =>
                          setDraft((old) =>
                            normalizeSuperWorkerPermissions({
                              ...old,
                              [key]: event.target.checked,
                            }),
                          )
                        }
                      />
                      {action === "view"
                        ? "Dekhein"
                        : action === "create"
                          ? "Add"
                          : action === "edit"
                            ? "Edit"
                            : "Delete"}
                    </label>
                  );
                })}
            </div>
            {draft[`${module}.view`] !== true && (
              <p className="mt-2 text-xs text-muted">
                Pehle Dekhein chalu karein; phir Add, Edit aur Delete ki ijazat di ja sakti hai.
              </p>
            )}
          </section>
        ))}
      </div>
      <p className="mt-3 rounded-xl border border-dashed border-line bg-paper px-3 py-2 text-sm text-muted">
        🔒 Settings, Team, PDF export, CNIC, inventory item/purchase/usage/
        correction aur finance deletion sirf owner ke liye locked hain. Inventory
        Edit se sirf audited purane stock ko batch diya ja sakta hai.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !changed}
          onClick={() => setConfirm("save")}
          className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50"
        >
          {busy ? "Save ho raha hai…" : "Ijazat save karein"}
        </button>
        <button
          type="button"
          disabled={busy || same(draft, STANDARD_SUPER_WORKER_PERMISSIONS)}
          onClick={() => setConfirm("standard")}
          className="min-h-11 rounded-xl border border-berseem bg-paper px-4 font-semibold text-berseem-deep disabled:opacity-50"
        >
          Standard par wapas
        </button>
      </div>
      {notice && (
        <p
          role="status"
          className="mt-3 text-sm font-semibold text-berseem-deep"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-udhaar"
        >
          {error}
        </p>
      )}
      {confirm && (
        <ConfirmActionDialog
          title={
            confirm === "save"
              ? "Sab Super workers ki ijazat save karein?"
              : "Standard ijazat wapas lagayein?"
          }
          message={
            confirm === "save"
              ? `Yeh tabdeeli ${count} Super workers par foran lagu hogi.`
              : `Standard daily-work rule ${count} Super workers par foran lagu hoga.`
          }
          confirmLabel={
            confirm === "save" ? "Save ijazat" : "Standard lagayein"
          }
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() =>
            confirm === "save"
              ? void save()
              : (setDraft({ ...STANDARD_SUPER_WORKER_PERMISSIONS }),
                setConfirm(null))
          }
        />
      )}
    </section>
  );
}

export function TeamAssistantsSection() {
  const client = useQueryClient(),
    team = useQuery({ queryKey: ["team-members"], queryFn: loadTeam }),
    workers = useQuery({ queryKey: ["workers"], queryFn: loadWorkers }),
    access = useQuery({
      queryKey: ["super-worker-access"],
      queryFn: loadAccess,
    });
  const [staffId, setStaffId] = useState(""),
    [pin, setPin] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [oneTimeCredentials, setOneTimeCredentials] =
      useState<OneTimeCredentials | null>(null);
  const unlinked = (workers.data?.workers ?? []).filter(
      (worker) =>
        worker.active &&
        !team.data?.some((member) => member.staff_id === worker.id),
    ),
    usedPhones = new Set(
      (team.data ?? [])
        .map((member) => normalizedSuperWorkerPhone(member.phone))
        .filter(Boolean),
    ),
    validPhoneWorkers = unlinked.filter((worker) => hasSuperWorkerPhone(worker.phone)),
    available = availableSuperWorkers(
      validPhoneWorkers,
      new Set((team.data ?? []).map((member) => member.staff_id)),
    ).filter((worker) => !usedPhones.has(normalizedSuperWorkerPhone(worker.phone))),
    selected = available.find((worker) => worker.id === staffId),
    missingPhone = unlinked.length - validPhoneWorkers.length,
    activeCount = team.data?.filter((member) => member.is_active).length ?? 0,
    teamReady = team.isSuccess && workers.isSuccess;
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["team-members"] }),
      client.invalidateQueries({ queryKey: ["worker-access"] }),
      client.invalidateQueries({ queryKey: ["workers"] }),
      client.invalidateQueries({ queryKey: ["super-worker-access"] }),
    ]);
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return setError("Kaam par maujood mulazim select karein.");
    if (!isSecureAssistantPin(pin)) return setError(assistantPinHelp);
    setBusy(true);
    setError("");
    setNotice("");
    setOneTimeCredentials(null);
    try {
      await manage({ action: "create", staffId: selected.id, pin });
      setOneTimeCredentials({
        name: selected.name,
        phone: selected.phone ?? "",
        pin,
      });
      setStaffId("");
      setPin("");
      setNotice(`${selected.name} ab Super worker hai.`);
      await refresh();
    } catch (issue) {
      setError(friendlyError(issue));
    } finally {
      setBusy(false);
    }
  };
  const setLogin = async (member: TeamMember, enabled: boolean) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await manage({
        action: "update",
        memberId: member.id,
        isActive: enabled,
      });
      setNotice(
        `${member.name} ka login ${enabled ? "chalu" : "band"} ho gaya.`,
      );
      await refresh();
    } catch (issue) {
      setError(friendlyError(issue));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-5">
      <div>
        <h3 className="font-display text-lg font-bold">
          Team · Super workers{" "}
          <span className="text-muted">({activeCount}/5)</span>
        </h3>
        <p className="mt-1 text-sm text-muted">
          Har Super worker aik maujooda mulazim record se linked hota hai.
          Tankhwah aur history duplicate nahi hoti.
        </p>
        {stagingDemoTeam && (
          <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
            Staging demo: koi bhi preview visitor Super workers manage kar sakta
            hai. Production mein sirf signed-in farm admin ko yeh access milega.
          </p>
        )}
      </div>
      {access.isLoading && (
        <p
          role="status"
          className="rounded-xl border border-line bg-paper p-4 text-sm text-muted"
        >
          Shared Super worker ijazat load ho rahi hai…
        </p>
      )}
      {access.isError && (
        <div
          role="alert"
          className="rounded-xl border border-udhaar bg-udhaar-soft p-4 text-sm text-udhaar"
        >
          Super worker ki shared ijazat load nahi hui.{" "}
          <button
            type="button"
            onClick={() => void access.refetch()}
            className="font-bold underline"
          >
            Dobara koshish
          </button>
        </div>
      )}
      {access.data && (
        <AccessCard
          key={access.data.version}
          access={access.data}
          count={activeCount}
          refresh={refresh}
          onSaved={setNotice}
        />
      )}
      <form
        onSubmit={(event) => void add(event)}
        className="grid gap-3 rounded-xl border border-line bg-ground p-4 md:grid-cols-2"
      >
        <label className="text-sm font-semibold">
          Mulazim select karein
          <select
            required
            value={selected ? staffId : ""}
            disabled={!teamReady || busy}
            onChange={(event) => {
              setStaffId(event.target.value);
              setError("");
            }}
            className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3"
          >
            <option value="">Kaam par maujood mulazim chunein</option>
            {available.map((worker) => (
              <option key={worker.id} value={worker.id}>
                {worker.name} · {worker.phone}
              </option>
            ))}
          </select>
          <Link
            href="/workers/"
            className="mt-1 inline-block text-xs font-semibold text-berseem-deep underline"
          >
            Naya worker add karein →
          </Link>
          {missingPhone > 0 && (
            <span className="mt-1 block text-xs text-muted">
              {missingPhone} mulazim ka phone missing ya ghalat hai. Pehle
              Workers mein unka 11 digit Pakistan mobile number save karein.
            </span>
          )}
          {!teamReady && (
            <span className="mt-1 block text-xs text-muted">
              Super worker list load ho rahi hai…
            </span>
          )}
        </label>
        <label className="text-sm font-semibold">
          Temporary PIN
          <div className="mt-1 flex gap-2">
            <input
              required
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              value={pin}
              onChange={(event) => {
                setPin(event.target.value.replace(/\D/g, "").slice(0, 4));
                setError("");
              }}
              placeholder="4 digits"
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-paper px-3"
            />
            <button
              type="button"
              onClick={() => {
                setPin(generatePin());
                setError("");
              }}
              className="min-h-11 rounded-xl border border-line bg-paper px-3 text-sm font-semibold"
            >
              Generate
            </button>
          </div>
          <span className="mt-1 block text-xs font-normal text-muted">
            {assistantPinHelp}
          </span>
        </label>
        <button
          disabled={
            busy || !teamReady || !selected || !isSecureAssistantPin(pin) || activeCount >= 5
          }
          className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50 md:col-span-2"
        >
          {busy ? "Save ho raha hai…" : "⭐ Super worker banayein"}
        </button>
      </form>
      {oneTimeCredentials && (
        <section className="rounded-xl border border-haldi bg-haldi-soft p-4">
          <p className="font-bold">
            Temporary PIN:{" "}
            <span className="select-all text-xl">{oneTimeCredentials.pin}</span>
          </p>
          <p className="mt-1 text-sm text-haldi-ink">
            Yeh PIN dobara nazar nahi aayega. Super worker pehli login par isay
            badlega.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard
                  .writeText(oneTimeCredentials.pin)
                  .then(() => setNotice("Temporary PIN copy ho gaya."))
                  .catch(() =>
                    setError(
                      "PIN copy nahi hua. Isay abhi likh lein; yeh dobara nazar nahi aayega.",
                    ),
                  )
              }
              className="min-h-11 rounded-xl border border-haldi px-3 font-semibold text-haldi-ink"
            >
              Copy PIN
            </button>
            <a
              href={superWorkerWhatsAppUrl(oneTimeCredentials)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-berseem px-3 font-semibold text-white"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-5 fill-current"
              >
                <path d="M12 2a9.75 9.75 0 0 0-8.35 14.8L2.5 21.5l4.83-1.27A9.75 9.75 0 1 0 12 2Zm0 17.75a7.72 7.72 0 0 1-3.93-1.08l-.28-.17-2.86.75.77-2.78-.18-.29A7.75 7.75 0 1 1 12 19.75Zm4.25-5.81c-.23-.12-1.34-.66-1.55-.73-.2-.08-.35-.12-.5.12-.14.22-.55.73-.68.88-.12.14-.25.16-.47.05a6.2 6.2 0 0 1-1.82-1.12 6.82 6.82 0 0 1-1.25-1.56c-.13-.22 0-.34.1-.45.1-.1.23-.25.34-.38.1-.13.14-.23.21-.39.07-.14.03-.28-.02-.4-.05-.11-.5-1.2-.69-1.64-.18-.43-.37-.37-.5-.38h-.43c-.15 0-.4.06-.61.29-.21.22-.8.78-.8 1.91s.82 2.22.94 2.37c.11.15 1.6 2.44 3.87 3.42.54.23.96.37 1.29.47.54.17 1.03.14 1.42.08.43-.06 1.34-.55 1.53-1.08.19-.52.19-.97.13-1.08-.05-.1-.2-.16-.43-.27Z" />
              </svg>
              WhatsApp par share karein
            </a>
          </div>
        </section>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl bg-berseem-soft p-3 text-sm text-berseem-deep"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-3 text-sm text-udhaar"
        >
          {error}
        </p>
      )}
      {team.data?.map((member) => (
        <section
          key={member.id}
          className="rounded-xl border border-line bg-paper p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="grid size-12 place-items-center rounded-full bg-haldi-soft text-xl"
              >
                ⭐
              </span>
              <div>
                <h4 className="font-display text-lg font-bold">
                  <Link
                    href={`/workers/profile/?id=${member.staff_id}`}
                    className="hover:underline"
                  >
                    {member.name}
                  </Link>{" "}
                  <span
                    className={`ml-1 rounded-full px-2 py-1 text-xs ${member.is_active ? "bg-berseem-soft text-berseem-deep" : "bg-ground text-muted"}`}
                  >
                    {member.is_active ? "Access chalu" : "Login band"}
                  </span>
                </h4>
                <p className="text-sm text-muted">
                  {member.phone}
                  {member.must_change_pin ? " · PIN change baqi" : ""}
                  {member.last_login_at
                    ? ` · Aakhri login ${new Date(member.last_login_at).toLocaleDateString()}`
                    : ""}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void setLogin(member, !member.is_active)}
              className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50"
            >
              {member.is_active ? "Login access band" : "Login access chalu"}
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
