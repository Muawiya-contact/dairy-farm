// This endpoint is intentionally available only when the staging project has
// STAGING_DEMO_TEAM_ACCESS=true. It exists solely because deploy previews do
// not require a user session. Production never receives that secret/function.
import bcrypt from "npm:bcryptjs@2.4.3";
import { assistantAuthPassword, corsHeaders, json, normalizePakistanPhone, serviceClient, validPin } from "../_shared/assistant-auth.ts";

type Action = "list" | "create" | "update" | "reset-pin" | "signed-photo-url" | "upload-owner-photo";

async function stagingAdminId() {
  if (Deno.env.get("STAGING_DEMO_TEAM_ACCESS") !== "true") throw new Error("Staging demo access is disabled.");
  const db = serviceClient();
  const demoEmail = "staging-team-demo@dairyfarm.internal";
  const { data: users, error: usersError } = await db.auth.admin.listUsers({ perPage: 100 });
  if (usersError) throw usersError;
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
  if (error || !data.user) throw error ?? new Error("Staging demo owner nahi bana.");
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

function validName(value: unknown) {
  return /^[\p{L}][\p{L}\s.'-]{1,79}$/u.test(String(value ?? "").trim());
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
    if (action === "create") {
      if (!validName(body.name)) return json({ error: "Naam 2 se 80 haroof ka hona chahiye." }, 400);
      if (!validPin(body.pin)) return json({ error: "Temporary PIN 4 digit hona chahiye." }, 400);
      const phone = normalizePakistanPhone(body.phone);
      const { data: members, error: membersError } = await db.rpc("staging_demo_team_members", { p_admin_id: adminId });
      if (membersError) throw membersError;
      if ((members ?? []).filter((member) => member.is_active).length >= 5) return json({ error: "Zyada se zyada 5 active assistants rakh sakte hain." }, 400);
      const memberId = crypto.randomUUID();
      const internalEmail = `assistant-${memberId}@dairyfarm.internal`;
      const { data: authData, error: authError } = await db.auth.admin.createUser({ email: internalEmail, password: await assistantAuthPassword(memberId, String(body.pin)), email_confirm: true, user_metadata: { assistant: true } });
      if (authError || !authData.user) throw authError ?? new Error("Assistant Auth account nahi bana.");
      const { data: id, error } = await db.rpc("create_assistant_member", { p_member_id: memberId, p_admin_id: adminId, p_auth_user_id: authData.user.id, p_name: String(body.name).trim(), p_phone: phone, p_internal_email: internalEmail, p_pin_hash: bcrypt.hashSync(String(body.pin), 12), p_permissions: body.permissions ?? null });
      if (error) { await db.auth.admin.deleteUser(authData.user.id); throw error; }
      return json({ id });
    }
    if (!body.memberId) return json({ error: "Assistant select karein." }, 400);
    const { data: members, error: memberError } = await db.rpc("staging_demo_assistant_auth_user", { p_admin_id: adminId, p_member_id: body.memberId });
    const member = members?.[0];
    if (memberError || !member) throw memberError ?? new Error("Assistant nahi mila.");
    let pinHash: string | null = null;
    if (action === "reset-pin") {
      if (!validPin(body.pin)) return json({ error: "Naya temporary PIN 4 digit hona chahiye." }, 400);
      const { error: passwordError } = await db.auth.admin.updateUserById(member.auth_user_id, { password: await assistantAuthPassword(member.id, String(body.pin)) });
      if (passwordError) throw passwordError;
      pinHash = bcrypt.hashSync(String(body.pin), 12);
    }
    if (action !== "update" && action !== "reset-pin") return json({ error: "Action sahi nahi." }, 400);
    const { data: updated, error } = await db.rpc("update_assistant_member", { p_admin_id: adminId, p_member_id: member.id, p_name: body.name ?? null, p_permissions: body.permissions ?? null, p_role_preset: body.rolePreset ?? null, p_is_active: body.isActive ?? null, p_pin_hash: pinHash, p_photo_path: null });
    if (error || !updated) throw error ?? new Error("Assistant update nahi hua.");
    return json({ ok: true });
  } catch (error) {
    console.error("assistant-demo-admin", error);
    const detail = error instanceof Error ? error.message : JSON.stringify(error);
    const message = /ASSISTANT_LIMIT_REACHED/.test(detail) ? "Zyada se zyada 5 active assistants rakh sakte hain."
      : /23505|duplicate key|team_members_phone_key/.test(detail) ? "Is phone number ke saath assistant pehle se maujood hai."
        : "Staging team update nahi hui. Dobara koshish karein.";
    return json({ error: message }, 500);
  }
});
