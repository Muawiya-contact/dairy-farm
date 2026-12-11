// This endpoint is intentionally available only when the staging project has
// STAGING_DEMO_TEAM_ACCESS=true. It exists solely because deploy previews do
// not require a user session. Production never receives that secret/function.
import bcrypt from "npm:bcryptjs@2.4.3";
import { assistantAuthPassword, corsHeaders, json, normalizePakistanPhone, serviceClient, validPin } from "../_shared/assistant-auth.ts";

type Action = "list" | "create" | "update" | "reset-pin";

async function stagingAdminId() {
  if (Deno.env.get("STAGING_DEMO_TEAM_ACCESS") !== "true") throw new Error("Staging demo access is disabled.");
  const db = serviceClient();
  const { data, error } = await db.schema("private").from("app_owner").select("user_id").limit(1).maybeSingle();
  if (error || !data?.user_id) throw error ?? new Error("Staging owner not configured.");
  return { db, adminId: data.user_id as string };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method allowed nahi." }, 405);
  try {
    const { db, adminId } = await stagingAdminId();
    const body = await request.json();
    const action = body.action as Action;
    if (action === "list") {
      const { data, error } = await db.schema("private").from("team_members").select("id,name,phone,role_preset,permissions,photo_path,is_active,must_change_pin,created_at").eq("admin_id", adminId).order("created_at");
      if (error) throw error;
      return json({ members: data ?? [] });
    }
    if (action === "create") {
      if (!String(body.name ?? "").trim()) return json({ error: "Mulazim ka naam likhein." }, 400);
      if (!validPin(body.pin)) return json({ error: "Temporary PIN 4 digit hona chahiye." }, 400);
      const phone = normalizePakistanPhone(body.phone);
      const { count, error: countError } = await db.schema("private").from("team_members").select("id", { count: "exact", head: true }).eq("admin_id", adminId).eq("is_active", true);
      if (countError) throw countError;
      if ((count ?? 0) >= 5) return json({ error: "Zyada se zyada 5 active assistants rakh sakte hain." }, 400);
      const memberId = crypto.randomUUID();
      const internalEmail = `assistant-${memberId}@dairyfarm.internal`;
      const { data: authData, error: authError } = await db.auth.admin.createUser({ email: internalEmail, password: await assistantAuthPassword(memberId, String(body.pin)), email_confirm: true, user_metadata: { assistant: true } });
      if (authError || !authData.user) throw authError ?? new Error("Assistant Auth account nahi bana.");
      const { data: id, error } = await db.rpc("create_assistant_member", { p_member_id: memberId, p_admin_id: adminId, p_auth_user_id: authData.user.id, p_name: String(body.name).trim(), p_phone: phone, p_internal_email: internalEmail, p_pin_hash: bcrypt.hashSync(String(body.pin), 12), p_permissions: body.permissions ?? null });
      if (error) { await db.auth.admin.deleteUser(authData.user.id); throw error; }
      return json({ id });
    }
    if (!body.memberId) return json({ error: "Assistant select karein." }, 400);
    const { data: member, error: memberError } = await db.schema("private").from("team_members").select("id,auth_user_id,phone").eq("id", body.memberId).eq("admin_id", adminId).maybeSingle();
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
    const message = error instanceof Error && /ASSISTANT_LIMIT_REACHED|duplicate key/.test(error.message) ? "Zyada se zyada 5 active assistants rakh sakte hain." : "Staging team update nahi hui. Dobara koshish karein.";
    return json({ error: message }, 500);
  }
});
