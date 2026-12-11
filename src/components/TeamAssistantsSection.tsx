"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { signedProfilePhotoUrl, uploadProfilePhoto } from "@/lib/profile-photos";

type TeamMember = { id: string; name: string; phone: string; role_preset: "standard" | "custom"; permissions: Record<string, boolean>; photo_path: string | null; is_active: boolean; must_change_pin: boolean; created_at: string };

const STANDARD: Record<string, boolean> = {
  "dashboard.view": true,
  "animals.view": true, "animals.create": true, "animals.edit": true, "animals.delete": false,
  "milk.view": true, "milk.create": true, "milk.edit": false, "milk.delete": false,
  "inventory.view": true, "inventory.create": false, "inventory.edit": false, "inventory.delete": false,
  "tasks.view": true, "tasks.create": true, "tasks.edit": true, "tasks.delete": false,
  "workers.view": false, "workers.create": false, "workers.edit": false, "workers.delete": false,
  "customers.view": false, "customers.create": false, "customers.edit": false, "customers.delete": false,
  "galla.view": false, "galla.create": false, "galla.edit": false, "galla.delete": false,
  "expenses.view": false, "expenses.create": false, "expenses.edit": false, "expenses.delete": false,
  "reports.view": false, "reports.export": false, "settings.view": false, "settings.edit": false, "team.manage": false,
};

const permissions = [
  ["animals", "Janwar"], ["milk", "Doodh"], ["inventory", "Inventory"], ["tasks", "Due kaam"], ["workers", "Workers / tankhwah"],
  ["customers", "Customers / Khata"], ["galla", "Galla"], ["expenses", "Kharcha"], ["reports", "Reports"], ["settings", "Settings"],
] as const;

// Deploy previews deliberately have authentication disabled. This narrow mode
// uses the staging-only Edge Function so the assistant-management UI can be
// tested without ever weakening the production admin endpoint.
const stagingDemoTeam = process.env.NEXT_PUBLIC_APP_ENV === "staging" && process.env.NEXT_PUBLIC_REQUIRE_AUTH === "false";

async function loadTeam(): Promise<TeamMember[]> {
  if (stagingDemoTeam) {
    const { data, error } = await getSupabase().functions.invoke("assistant-demo-admin", { body: { action: "list" } });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    return data?.members ?? [];
  }
  const rpc = getSupabase().rpc.bind(getSupabase()) as unknown as (name: string) => Promise<{ data: TeamMember[] | null; error: Error | null }>;
  const { data, error } = await rpc("team_members_for_admin");
  if (error) throw error;
  return data ?? [];
}

function generatePin() { return String(1000 + Math.floor(Math.random() * 9000)); }
const validAssistantName = (value: string) => /^[\p{L}][\p{L}\s.'-]{1,79}$/u.test(value.trim());
const validAssistantPhone = (value: string) => /^03\d{9}$/.test(value);
const validAssistantPin = (value: string) => /^\d{4}$/.test(value);

async function manage(body: Record<string, unknown>) {
  const { data, error } = await getSupabase().functions.invoke(stagingDemoTeam ? "assistant-demo-admin" : "assistant-admin", { body });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
}

function AssistantAvatar({ member }: { member: TeamMember }) {
  const photo = useQuery({ queryKey: ["assistant-profile-photo", member.id, member.photo_path], queryFn: () => signedProfilePhotoUrl(member.photo_path ?? ""), enabled: Boolean(member.photo_path), retry: false });
  return photo.data ? <img src={photo.data} alt="" className="size-12 rounded-full border border-line object-cover" /> : <span aria-hidden="true" className="grid size-12 place-items-center rounded-full bg-berseem-soft font-display text-lg font-bold text-berseem-deep">{member.name.trim().slice(0, 1).toUpperCase()}</span>;
}

export function TeamAssistantsSection() {
  const client = useQueryClient();
  const team = useQuery({ queryKey: ["team-members"], queryFn: loadTeam });
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const formReady = validAssistantName(name) && validAssistantPhone(phone) && validAssistantPin(pin);
  const refresh = () => client.invalidateQueries({ queryKey: ["team-members"] });
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!validAssistantName(name)) { setError("Naam 2 se 80 haroof ka hona chahiye."); return; }
    if (!validAssistantPhone(phone)) { setError("Phone number 03 se shuru hone wale poore 11 digits ka hona chahiye."); return; }
    if (!validAssistantPin(pin)) { setError("Temporary PIN poore 4 digits ka hona chahiye."); return; }
    setBusy(true); setError(""); setNotice("");
    try { await manage({ action: "create", name, phone, pin, permissions: STANDARD }); setName(""); setPhone(""); setPin(""); setNotice("Assistant add ho gaya. Temporary PIN usay mehfooz tareeqay se bhej dein."); await refresh(); }
    catch (addError) { setError(friendlyError(addError)); } finally { setBusy(false); }
  };
  const update = async (member: TeamMember, next: Partial<Pick<TeamMember, "permissions" | "is_active" | "role_preset">>) => {
    setBusy(true); setError(""); setNotice("");
    try { await manage({ action: "update", memberId: member.id, name: member.name, permissions: next.permissions ?? member.permissions, rolePreset: next.role_preset ?? member.role_preset, isActive: next.is_active ?? member.is_active }); await refresh(); }
    catch (updateError) { setError(friendlyError(updateError)); } finally { setBusy(false); }
  };
  const resetPin = async (member: TeamMember) => {
    const temporaryPin = generatePin();
    setBusy(true); setError(""); setNotice("");
    try { await manage({ action: "reset-pin", memberId: member.id, phone: member.phone, pin: temporaryPin }); setNotice(`${member.name} ka naya temporary PIN: ${temporaryPin}. Isay ab mehfooz tareeqay se share karein.`); await refresh(); }
    catch (resetError) { setError(friendlyError(resetError)); } finally { setBusy(false); }
  };
  const remove = async (member: TeamMember) => {
    if (!window.confirm(`${member.name} ka access band kar dein? Unki purani history mehfooz rahegi.`)) return;
    await update(member, { is_active: false });
    setNotice(`${member.name} ka access band ho gaya. History delete nahi hui.`);
  };
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoTarget, setPhotoTarget] = useState<TeamMember | null>(null);
  const selectPhoto = (member: TeamMember) => { setPhotoTarget(member); photoInput.current?.click(); };
  const uploadPhoto = async (file: File) => {
    const member = photoTarget;
    if (!member) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const photoPath = await uploadProfilePhoto(`assistants/${member.id}`, file);
      await manage({ action: "update", memberId: member.id, name: member.name, permissions: member.permissions, rolePreset: member.role_preset, isActive: member.is_active, photoPath });
      setNotice(`${member.name} ki profile photo save ho gayi.`); await refresh();
    } catch (uploadError) { setError(friendlyError(uploadError)); }
    finally { setBusy(false); setPhotoTarget(null); if (photoInput.current) photoInput.current.value = ""; }
  };
  return <div className="grid gap-5">
    <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); }} />
    <div><h3 className="font-display text-lg font-bold">Team & Assistants <span className="text-muted">({team.data?.filter((member) => member.is_active).length ?? 0}/5)</span></h3><p className="mt-1 text-sm text-muted">Standard role mein sirf daily farm operations milte hain. Galla, reports, settings aur delete access band rehta hai.</p>{stagingDemoTeam && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Staging demo: koi bhi preview visitor assistants manage kar sakta hai. Production mein sirf signed-in farm admin ko yeh access milega.</p>}</div>
    <form onSubmit={(event) => void add(event)} className="grid gap-3 rounded-xl border border-line bg-ground p-4 md:grid-cols-3">
      <label className="text-sm font-semibold">Naam<input required minLength={2} maxLength={80} value={name} onChange={(event) => { setName(event.target.value.slice(0, 80)); setError(""); }} placeholder="Ali" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3" /></label>
      <label className="text-sm font-semibold">Phone<input required type="tel" inputMode="numeric" pattern="03[0-9]{9}" maxLength={11} value={phone} onChange={(event) => { setPhone(event.target.value.replace(/\D/g, "").slice(0, 11)); setError(""); }} placeholder="03001234567" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3" /></label>
      <label className="text-sm font-semibold">Temporary PIN<div className="mt-1 flex gap-2"><input required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, "").slice(0, 4)); setError(""); }} placeholder="1234" className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-paper px-3" /><button type="button" onClick={() => { setPin(generatePin()); setError(""); }} className="min-h-11 rounded-xl border border-line bg-paper px-3 text-sm font-semibold">Generate</button></div></label>
      <button disabled={busy || !formReady || (team.data?.filter((member) => member.is_active).length ?? 0) >= 5} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50 md:col-span-3">{busy ? "Save ho raha hai…" : "Assistant shamil karein"}</button>
    </form>
    {notice && <p role="status" className="rounded-xl bg-berseem-soft p-3 text-sm text-berseem-deep">{notice}</p>}{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-udhaar">{error}</p>}
    {team.isPending && <p role="status" className="text-muted">Team load ho rahi hai…</p>}
    {team.data?.map((member) => <section key={member.id} className="rounded-xl border border-line bg-paper p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><AssistantAvatar member={member} /><div><h4 className="font-display text-lg font-bold">{member.name} <span className={`ml-1 rounded-full px-2 py-1 text-xs ${member.is_active ? "bg-berseem-soft text-berseem-deep" : "bg-ground text-muted"}`}>{member.is_active ? "Access chalu" : "Access band"}</span></h4><p className="text-sm text-muted">{member.phone} · {member.role_preset === "standard" ? "Rozmarra" : "Apni marzi"}{member.must_change_pin ? " · PIN change baqi" : ""}</p></div></div><div className="flex flex-wrap gap-2">{!stagingDemoTeam && <button type="button" disabled={busy} onClick={() => selectPhoto(member)} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold">Photo badlein</button>}<button type="button" disabled={busy} onClick={() => void update(member, { is_active: !member.is_active })} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold">{member.is_active ? "Access band" : "Access chalu"}</button>{member.is_active && <button type="button" disabled={busy} onClick={() => void remove(member)} className="min-h-10 rounded-xl border border-red-200 px-3 text-sm font-semibold text-udhaar">Remove</button>}<button type="button" disabled={busy || !member.is_active} onClick={() => void resetPin(member)} className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold">PIN reset</button></div></div>
      <details className="mt-3"><summary className="cursor-pointer font-semibold text-berseem-deep">Permissions badlein</summary><div className="mt-3 grid gap-2 sm:grid-cols-2">{permissions.map(([module, label]) => <div key={module} className="rounded-lg border border-line p-3"><p className="font-semibold">{label}</p><div className="mt-2 flex flex-wrap gap-2">{["view", "create", "edit", "delete"].filter((action) => STANDARD[`${module}.${action}`] !== undefined).map((action) => { const key = `${module}.${action}`; const allowed = member.permissions[key] === true; return <label key={key} className="flex min-h-10 items-center gap-2 rounded-lg bg-ground px-2 text-sm"><input type="checkbox" checked={allowed} disabled={busy} onChange={() => { const next = { ...member.permissions, [key]: !allowed }; const preset = JSON.stringify(next) === JSON.stringify(STANDARD) ? "standard" : "custom"; void update(member, { permissions: next, role_preset: preset }); }} />{action === "view" ? "Dekhein" : action === "create" ? "Add" : action === "edit" ? "Edit" : "Delete"}</label>; })}</div></div>)}</div><button type="button" disabled={busy} onClick={() => void update(member, { permissions: STANDARD, role_preset: "standard" })} className="mt-3 min-h-10 rounded-xl border border-berseem px-3 text-sm font-semibold text-berseem-deep">Reset to Standard</button></details>
    </section>)}
  </div>;
}
