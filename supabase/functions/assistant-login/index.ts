import bcrypt from "npm:bcryptjs@2.4.3";
import { assistantAuthPassword, corsHeaders, json, normalizePakistanPhone, passwordSession, requestIp, serviceClient, validPin } from "../_shared/assistant-auth.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method allowed nahi." }, 405);
  try {
    const { phone: rawPhone, pin } = await request.json();
    let phone: string;
    try { phone = normalizePakistanPhone(rawPhone); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "Phone number sahi likhein." }, 400); }
    if (!validPin(pin)) return json({ error: "4 digit PIN likhein." }, 400);
    const db = serviceClient();
    const ip = requestIp(request);
    const { data: allowed, error: rateError } = await db.rpc("assistant_login_allowed", { p_phone: phone, p_ip_address: ip });
    if (rateError) throw rateError;
    if (!allowed) return json({ error: "Bohat zyada koshish hui. 15 minute baad dobara try karein." }, 429);
    const { data: records, error } = await db.rpc("assistant_login_record", { p_phone: phone });
    if (error) throw error;
    const member = records?.[0];
    if (!member || !member.is_active || !bcrypt.compareSync(String(pin), member.pin_hash)) {
      await db.rpc("record_assistant_login_attempt", { p_phone: phone, p_ip_address: ip });
      return json({ error: "Phone number ya PIN sahi nahi." }, 401);
    }
    const password = await assistantAuthPassword(member.id, String(pin));
    let session;
    try {
      session = await passwordSession(member.internal_email, password);
    } catch {
      // The visible four-digit PIN is the source of truth. If an older Auth
      // password has drifted, repair it only after its stored PIN hash has
      // already been verified above, then issue the requested session.
      const { error: repairError } = await db.auth.admin.updateUserById(
        member.auth_user_id,
        { password },
      );
      if (repairError) throw repairError;
      session = await passwordSession(member.internal_email, password);
    }
    return json({ session, mustChangePin: member.must_change_pin });
  } catch (error) {
    console.error("assistant-login", error);
    return json({ error: "Assistant login abhi nahi ho saka. Dobara koshish karein." }, 500);
  }
});
