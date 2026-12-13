import bcrypt from "npm:bcryptjs@2.4.3";
import {
  assistantAuthPassword,
  corsHeaders,
  json,
  normalizePakistanPhone,
  requireUser,
  secureNewPin,
  serviceClient,
} from "../_shared/assistant-auth.ts";

type Action = "create" | "update" | "revoke" | "set-access" | "get-access";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST")
    return json({ error: "Method allowed nahi." }, 405);
  try {
    const admin = await requireUser(request);
    const db = serviceClient();
    const { data: access, error: accessError } = await db.rpc(
      "team_admin_for_user",
      { p_user_id: admin.id },
    );
    if (accessError) throw accessError;
    if (!access)
      return json({ error: "Sirf farm admin team manage kar sakta hai." }, 403);
    const body = await request.json();
    const action = body.action as Action;
    if (action === "get-access") {
      const { data, error } = await db.rpc(
        "super_worker_access_for_service_admin",
        { p_admin_id: admin.id },
      );
      if (error) throw error;
      const access = data?.[0];
      if (!access) throw new Error("SUPER_WORKER_ACCESS_MISSING");
      return json({ access });
    }
    if (action === "set-access") {
      const { data, error } = await db.rpc(
        "set_super_worker_access_for_admin",
        {
          p_admin_id: admin.id,
          p_permissions: body.permissions,
          p_expected_version: body.expectedVersion,
        },
      );
      if (error) throw error;
      return json({ version: data });
    }
    if (action === "create") {
      if (!secureNewPin(body.pin))
        return json(
          {
            error:
              "4 digits ka mazboot PIN dein; 0000, 1111, 1234 aur 4321 allowed nahi hain.",
          },
          400,
        );
      if (typeof body.staffId !== "string")
        return json({ error: "Super worker select karein." }, 400);
      const { data: worker, error: workerError } = await db
        .from("staff")
        .select("id, phone, active")
        .eq("id", body.staffId)
        .maybeSingle();
      if (workerError || !worker)
        return json(
          { error: "Mulazim nahi mila. Page dobara load karein." },
          400,
        );
      if (!worker.active)
        return json(
          { error: "Retired mulazim ko Super worker nahi bana sakte." },
          400,
        );
      try {
        normalizePakistanPhone(worker.phone);
      } catch {
        return json(
          {
            error:
              "Is mulazim ka 11 digit Pakistan mobile number Workers mein save karein, phir Super worker banayein.",
          },
          400,
        );
      }
      const memberId = crypto.randomUUID();
      const internalEmail = `assistant-${memberId}@dairyfarm.internal`;
      const { data: authData, error: authError } =
        await db.auth.admin.createUser({
          email: internalEmail,
          password: await assistantAuthPassword(memberId, String(body.pin)),
          email_confirm: true,
          user_metadata: { assistant: true },
        });
      if (authError || !authData.user)
        throw authError ?? new Error("Assistant Auth account nahi bana.");
      const { data: id, error } = await db.rpc("create_super_worker", {
        p_member_id: memberId,
        p_admin_id: admin.id,
        p_auth_user_id: authData.user.id,
        p_staff_id: body.staffId,
        p_internal_email: internalEmail,
        p_pin_hash: bcrypt.hashSync(String(body.pin), 12),
        p_permissions: body.permissions ?? null,
      });
      if (error) {
        await db.auth.admin.deleteUser(authData.user.id);
        throw error;
      }
      return json({ id });
    }
    if (action === "update" || action === "revoke") {
      if (!body.memberId)
        return json({ error: "Assistant select karein." }, 400);
      const { data: updated, error } = await db.rpc("update_assistant_member", {
        p_admin_id: admin.id,
        p_member_id: body.memberId,
        p_name: null,
        p_permissions: body.permissions ?? null,
        p_role_preset: body.rolePreset ?? null,
        p_is_active: action === "revoke" ? false : (body.isActive ?? null),
        p_pin_hash: null,
        p_photo_path: body.photoPath ?? null,
      });
      if (error || !updated)
        throw error ?? new Error("Assistant update nahi hua.");
      return json({ ok: true });
    }
    return json({ error: "Action sahi nahi." }, 400);
  } catch (error) {
    console.error("assistant-admin", error);
    const detail =
      error instanceof Error ? error.message : JSON.stringify(error);
    const message = /ASSISTANT_LIMIT_REACHED/.test(detail)
      ? "Zyada se zyada 5 active assistants rakh sakte hain."
      : /SUPER_WORKER_ACCESS_STALE/.test(detail)
        ? "Kisi aur ne ijazat badal di. Page refresh karein."
        : /SUPER_WORKER_ACCESS_INVALID/.test(detail)
          ? "Super worker ki ijazat mukammal aur sahi honi chahiye."
          : /SUPER_WORKER_NOT_ALLOWED/.test(detail)
            ? "Sirf farm malik yeh ijazat badal sakta hai."
            : /SUPER_WORKER_PHONE_TAKEN|team_members_phone_key/.test(detail)
              ? "Yeh phone number pehle se kisi Super worker ka hai."
              : /SUPER_WORKER_PHONE_REQUIRED/.test(detail)
                ? "Is mulazim ka 11 digit Pakistan mobile number Workers mein save karein, phir Super worker banayein."
                : /SUPER_WORKER_(EXISTS|STAFF_INACTIVE)/.test(detail)
                  ? "Is worker ko abhi Super worker nahi banaya ja sakta."
                  : "Team update nahi hui. Internet check karke dobara koshish karein.";
    return json({ error: message }, 500);
  }
});
