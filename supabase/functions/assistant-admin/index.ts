import bcrypt from "npm:bcryptjs@2.4.3";
import { assistantAuthPassword, corsHeaders, json, normalizePakistanPhone, requireUser, serviceClient, validPin } from "../_shared/assistant-auth.ts";

type Action = "create" | "update" | "reset-pin";
const validName = (value: unknown) => /^[\p{L}][\p{L}\s.'-]{1,79}$/u.test(String(value ?? "").trim());

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method allowed nahi." }, 405);
  try {
    const admin = await requireUser(request);
    const db = serviceClient();
    const { data: access, error: accessError } = await db.rpc("team_admin_for_user", { p_user_id: admin.id });
    if (accessError) throw accessError;
    if (!access) return json({ error: "Sirf farm admin team manage kar sakta hai." }, 403);
    const body = await request.json();
    const action = body.action as Action;
    if (action === "create") {
      if (!validName(body.name)) return json({ error: "Naam 2 se 80 haroof ka hona chahiye." }, 400);
      if (!validPin(body.pin)) return json({ error: "Temporary PIN 4 digit hona chahiye." }, 400);
      const phone = normalizePakistanPhone(body.phone);
      const memberId = crypto.randomUUID();
      const internalEmail = `assistant-${memberId}@dairyfarm.internal`;
      const { data: authData, error: authError } = await db.auth.admin.createUser({ email: internalEmail, password: await assistantAuthPassword(memberId, String(body.pin)), email_confirm: true, user_metadata: { assistant: true } });
      if (authError || !authData.user) throw authError ?? new Error("Assistant Auth account nahi bana.");
      const { data: id, error } = await db.rpc("create_assistant_member", {
        p_member_id: memberId, p_admin_id: admin.id, p_auth_user_id: authData.user.id, p_name: String(body.name).trim(), p_phone: phone,
        p_internal_email: internalEmail, p_pin_hash: bcrypt.hashSync(String(body.pin), 12), p_permissions: body.permissions ?? null,
      });
      if (error) {
        await db.auth.admin.deleteUser(authData.user.id);
        throw error;
      }
      return json({ id });
    }
    if (action === "update" || action === "reset-pin") {
      if (!body.memberId) return json({ error: "Assistant select karein." }, 400);
      const pinHash = action === "reset-pin" ? (validPin(body.pin) ? bcrypt.hashSync(String(body.pin), 12) : null) : null;
      if (action === "reset-pin" && !pinHash) return json({ error: "Naya temporary PIN 4 digit hona chahiye." }, 400);
      if (action === "reset-pin") {
        const phone = normalizePakistanPhone(body.phone);
        const { data: records, error: lookupError } = await db.rpc("assistant_login_record", { p_phone: phone });
        const member = records?.[0];
        if (lookupError || !member || member.id !== body.memberId) throw lookupError ?? new Error("Assistant nahi mila.");
        // Update Supabase Auth first. If it fails, the existing phone/PIN remains
        // usable; the private hash is changed only after Auth accepts the PIN.
        const { error: passwordError } = await db.auth.admin.updateUserById(member.auth_user_id, { password: await assistantAuthPassword(member.id, String(body.pin)) });
        if (passwordError) throw passwordError;
      }
      const { data: updated, error } = await db.rpc("update_assistant_member", {
        p_admin_id: admin.id, p_member_id: body.memberId, p_name: body.name ?? null, p_permissions: body.permissions ?? null,
        p_role_preset: body.rolePreset ?? null, p_is_active: body.isActive ?? null, p_pin_hash: pinHash,
        p_photo_path: body.photoPath ?? null,
      });
      if (error || !updated) throw error ?? new Error("Assistant update nahi hua.");
      return json({ ok: true });
    }
    return json({ error: "Action sahi nahi." }, 400);
  } catch (error) {
    console.error("assistant-admin", error);
    const detail = error instanceof Error ? error.message : JSON.stringify(error);
    const message = /ASSISTANT_LIMIT_REACHED/.test(detail) ? "Zyada se zyada 5 active assistants rakh sakte hain."
      : /23505|duplicate key|team_members_phone_key/.test(detail) ? "Is phone number ke saath assistant pehle se maujood hai."
        : "Team update nahi hui. Dobara koshish karein.";
    return json({ error: message }, 500);
  }
});
