// This endpoint is intentionally available only when the staging project has
// STAGING_DEMO_TEAM_ACCESS=true. It exists solely because deploy previews do
// not require a user session. Production never receives that secret/function.
import bcrypt from "npm:bcryptjs@2.4.3";
import { assistantAuthPassword, corsHeaders, json, normalizePakistanPhone, secureNewPin, serviceClient } from "../_shared/assistant-auth.ts";

type Action = "list" | "get-access" | "set-access" | "create" | "update" | "revoke" | "signed-photo-url" | "upload-owner-photo" | "delete-worker";

async function stagingAdminId() {
  if (Deno.env.get("STAGING_DEMO_TEAM_ACCESS") !== "true") throw new Error("STAGING_DEMO_ACCESS_DISABLED");
  const db = serviceClient();
  const configuredAdminId = Deno.env.get("STAGING_DEMO_ADMIN_ID");
  if (configuredAdminId) return { db, adminId: configuredAdminId };
  const demoEmail = "staging-team-demo@dairyfarm.internal";
  const { data: users, error: usersError } = await db.auth.admin.listUsers({ perPage: 100 });
  if (usersError || !users) throw new Error(`STAGING_AUTH_LOOKUP_FAILED:${usersError?.message ?? "empty result"}`);
  const existing = users.users.find((user) => user.email === demoEmail);
  if (existing) return { db, adminId: existing.id };
  // Preview mode has no actual signed-in owner. Keep demo assistants grouped
  // beneath one server-created staging account, never a customer account.
  const { data, error } = await db.auth.admin.createUser({
    email: demoEmail,
    password: `staging-${crypto.randomUUID()}`,
    email_confirm: true,
    user_metadata: { staging_demo_owner: true },
  });
  if (error || !data.user) throw new Error("STAGING_DEMO_OWNER_CREATE_FAILED");
  return { db, adminId: data.user.id };
}

function imageExtension(contentType: unknown) {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  if (contentType === "image/jpeg") return "jpg";
  throw new Error("JPEG, PNG ya WebP photo chunein.");
}

function decodeImage(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 2_800_000) throw new Error("Photo 2 MB ya us se chhoti honi chahiye.");
  const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  if (!bytes.byteLength || bytes.byteLength > 2 * 1024 * 1024) throw new Error("Photo 2 MB ya us se chhoti honi chahiye.");
  return bytes;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method allowed nahi." }, 405);
  try {
    const { db, adminId } = await stagingAdminId();
    const body = await request.json();
    const action = body.action as Action;
    if (action === "list") {
      const { data, error } = await db.rpc("staging_demo_team_members", { p_admin_id: adminId });
      if (error) throw error;
      return json({ members: data ?? [] });
    }
    if (action === "get-access") {
      const { data, error } = await db.rpc("staging_demo_super_worker_access", { p_admin_id: adminId });
      if (error) throw error;
      return json({ access: data?.[0] ?? null });
    }
    if (action === "set-access") {
      const { data, error } = await db.rpc("staging_set_super_worker_access", {
        p_admin_id: adminId, p_permissions: body.permissions, p_expected_version: body.expectedVersion,
      });
      if (error) throw error;
      return json({ version: data });
    }
    if (action === "signed-photo-url") {
      const path = String(body.path ?? "");
      if (!/^(owners|assistants)\/[0-9a-zA-Z/_-]+\.(jpg|png|webp)$/.test(path)) return json({ error: "Photo path sahi nahi." }, 400);
      const { data, error } = await db.storage.from("profile-photos").createSignedUrl(path, 60 * 30);
      if (error || !data?.signedUrl) throw error ?? new Error("Photo URL nahi bani.");
      return json({ signedUrl: data.signedUrl });
    }
    if (action === "upload-owner-photo") {
      const extension = imageExtension(body.contentType);
      const bytes = decodeImage(body.fileBase64);
      const { data: current, error: currentError } = await db.from("settings").select("owner_photo_path").eq("id", 1).single();
      if (currentError) throw currentError;
      const path = `owners/staging-demo/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await db.storage.from("profile-photos").upload(path, bytes, { contentType: String(body.contentType), upsert: false });
      if (uploadError) throw uploadError;
      const { error: saveError } = await db.from("settings").update({ owner_photo_path: path }).eq("id", 1);
      if (saveError) { await db.storage.from("profile-photos").remove([path]); throw saveError; }
      if (current?.owner_photo_path && current.owner_photo_path !== path) await db.storage.from("profile-photos").remove([current.owner_photo_path]);
      return json({ path });
    }
    if (action === "delete-worker") {
      const staffId = String(body.staffId ?? ""); const confirmedName = String(body.confirmedName ?? "");
      const { data: worker, error: workerError } = await db.from("staff").select("id, name, active").eq("id", staffId).maybeSingle();
      if (workerError || !worker) return json({ error: "Mulazim nahi mila. Page dobara load karein." }, 404);
      if (worker.active) return json({ error: "Pehle mulazim ko retire karein, phir permanently delete karein." }, 400);
      if (worker.name !== confirmedName) return json({ error: "Tasdeeq ke liye mulazim ka bilkul wohi naam likhein." }, 400);
      const { data: deleted, error: deleteError } = await db.rpc("delete_worker_permanently", { p_staff_id: staffId, p_confirm_name: confirmedName });
      if (deleteError) throw deleteError;
      const authUserId = deleted?.[0]?.auth_user_id;
      if (authUserId) await db.auth.admin.deleteUser(authUserId);
      const photoPath = deleted?.[0]?.photo_path;
      const idCardPaths = [deleted?.[0]?.cnic_front_path, deleted?.[0]?.cnic_back_path].filter((path): path is string => Boolean(path));
      if (photoPath) await db.storage.from("staff-photos").remove([photoPath]);
      if (idCardPaths.length) await db.storage.from("staff-id-cards").remove(idCardPaths);
      return json({ ok: true });
    }
    if (action === "create") {
      if (!secureNewPin(body.pin)) return json({ error: "4 digits ka mazboot PIN dein; 0000, 1111, 1234 aur 4321 allowed nahi hain." }, 400);
      if (typeof body.staffId !== "string") return json({ error: "Super worker select karein." }, 400);
      const { data: worker, error: workerError } = await db.from("staff").select("id, phone, active").eq("id", body.staffId).maybeSingle();
      if (workerError || !worker) return json({ error: "Mulazim nahi mila. Page dobara load karein." }, 400);
      if (!worker.active) return json({ error: "Retired mulazim ko Super worker nahi bana sakte." }, 400);
      try { normalizePakistanPhone(worker.phone); } catch { return json({ error: "Is mulazim ka 11 digit Pakistan mobile number Workers mein save karein, phir Super worker banayein." }, 400); }
      const { data: members, error: membersError } = await db.rpc("staging_demo_team_members", { p_admin_id: adminId });
      if (membersError) throw membersError;
      if ((members ?? []).filter((member) => member.is_active).length >= 5) return json({ error: "Zyada se zyada 5 active assistants rakh sakte hain." }, 400);
      const memberId = crypto.randomUUID();
      const internalEmail = `assistant-${memberId}@dairyfarm.internal`;
      const { data: authData, error: authError } = await db.auth.admin.createUser({ email: internalEmail, password: await assistantAuthPassword(memberId, String(body.pin)), email_confirm: true, user_metadata: { assistant: true } });
      if (authError || !authData.user) throw authError ?? new Error("Assistant Auth account nahi bana.");
      const { data: id, error } = await db.rpc("create_super_worker", { p_member_id: memberId, p_admin_id: adminId, p_auth_user_id: authData.user.id, p_staff_id: body.staffId, p_internal_email: internalEmail, p_pin_hash: bcrypt.hashSync(String(body.pin), 12), p_permissions: body.permissions ?? null });
      if (error) { await db.auth.admin.deleteUser(authData.user.id); throw error; }
      return json({ id });
    }
    if (!body.memberId) return json({ error: "Assistant select karein." }, 400);
    const { data: members, error: memberError } = await db.rpc("staging_demo_assistant_auth_user", { p_admin_id: adminId, p_member_id: body.memberId });
    const member = members?.[0];
    if (memberError || !member) throw memberError ?? new Error("Assistant nahi mila.");
    if (action !== "update" && action !== "revoke") return json({ error: "Action sahi nahi." }, 400);
    const { data: updated, error } = await db.rpc("staging_set_super_worker_login_access", { p_admin_id: adminId, p_member_id: member.id, p_is_active: action === "revoke" ? false : body.isActive === true });
    if (error || !updated) throw error ?? new Error("Assistant update nahi hua.");
    return json({ ok: true });
  } catch (error) {
    console.error("assistant-demo-admin", error);
    const detail = error instanceof Error ? error.message : JSON.stringify(error);
    const message = /STAGING_DEMO_ACCESS_DISABLED/.test(detail) ? "Staging demo team access abhi configured nahi. Farm admin se rabta karein."
      : /STAGING_AUTH_LOOKUP_FAILED|STAGING_DEMO_OWNER_CREATE_FAILED/.test(detail) ? "Staging demo owner account ready nahi. Farm admin se rabta karein."
      : /ASSISTANT_LIMIT_REACHED/.test(detail) ? "Zyada se zyada 5 active assistants rakh sakte hain."
      : /SUPER_WORKER_ACCESS_STALE/.test(detail) ? "Kisi aur ne ijazat badal di. Page refresh karein."
      : /SUPER_WORKER_ACCESS_INVALID/.test(detail) ? "Super worker ki ijazat mukammal aur sahi honi chahiye."
      : /SUPER_WORKER_PHONE_TAKEN|team_members_phone_key/.test(detail) ? "Yeh phone number pehle se kisi Super worker ka hai."
      : /SUPER_WORKER_PHONE_REQUIRED/.test(detail) ? "Is mulazim ka 11 digit Pakistan mobile number Workers mein save karein, phir Super worker banayein."
      : /SUPER_WORKER_(EXISTS|STAFF_INACTIVE)/.test(detail) ? "Is worker ko abhi Super worker nahi banaya ja sakta."
      : /WORKER_DELETE_CONFIRM_NAME/.test(detail) ? "Tasdeeq ke liye mulazim ka bilkul wohi naam likhein."
      : /WORKER_DELETE_MONTH_LOCKED/.test(detail) ? "Is mulazim ka locked mahina hai; permanently delete nahi ho sakta."
      : /WORKER_DELETE_NOT_ALLOWED/.test(detail) ? "Staging delete access configured nahi hai."
        : "Staging team update nahi hui. Internet check karke dobara koshish karein.";
    return json({ error: message }, 500);
  }
});
