import bcrypt from "npm:bcryptjs@2.4.3";
import { assistantAuthPassword, corsHeaders, json, requireUser, secureNewPin, serviceClient, validPin } from "../_shared/assistant-auth.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method allowed nahi." }, 405);
  try {
    const user = await requireUser(request);
    const { currentPin, newPin } = await request.json();
    if (!validPin(currentPin)) return json({ error: "Current PIN 4 digit hona chahiye." }, 400);
    if (!secureNewPin(newPin)) return json({ error: "Naya PIN 4 digits ka mazboot PIN dein; 0000, 1111, 1234 aur 4321 allowed nahi hain." }, 400);
    if (currentPin === newPin) return json({ error: "Naya PIN puranay PIN se mukhtalif rakhein." }, 400);
    const db = serviceClient();
    const { data: records, error } = await db.rpc("assistant_for_auth_user", { p_auth_user_id: user.id });
    if (error) throw error;
    const member = records?.[0];
    if (!member?.is_active || !bcrypt.compareSync(String(currentPin), member.pin_hash)) return json({ error: "Current PIN sahi nahi." }, 401);
    const { error: authError } = await db.auth.admin.updateUserById(member.auth_user_id, { password: await assistantAuthPassword(member.id, String(newPin)) });
    if (authError) throw authError;
    const { data: updated, error: updateError } = await db.rpc("update_assistant_pin", { p_auth_user_id: member.auth_user_id, p_pin_hash: bcrypt.hashSync(String(newPin), 12) });
    if (updateError || !updated) throw updateError ?? new Error("PIN update nahi hua.");
    return json({ ok: true });
  } catch (error) {
    console.error("assistant-change-pin", error);
    return json({ error: error instanceof Error ? error.message : "PIN update nahi hua." }, 500);
  }
});
