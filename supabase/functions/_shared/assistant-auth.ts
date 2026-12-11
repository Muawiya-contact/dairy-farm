import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
// `SUPABASE_SERVICE_ROLE_KEY` is supplied by hosted functions. Staging may
// explicitly provide the same credential under this app-specific name when a
// preview needs isolated demo-admin writes.
const serviceRoleKey = Deno.env.get("DAIRY_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

export const corsHeaders = {
  // Lock production calls to the public app origin through this function's
  // secret. Keeping '*' as the local/staging fallback preserves the isolated
  // demo preview workflow without exposing a service-role key to the browser.
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-forwarded-for",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

export function serviceClient() {
  if (!url || !serviceRoleKey) throw new Error("Server authentication configuration is missing.");
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${serviceRoleKey}` } },
  });
}

export function normalizePakistanPhone(input: unknown) {
  const value = String(input ?? "").trim().replace(/[\s()-]/g, "");
  if (/^03\d{9}$/.test(value)) return `+92${value.slice(1)}`;
  if (/^923\d{9}$/.test(value)) return `+${value}`;
  if (/^\+923\d{9}$/.test(value)) return value;
  throw new RangeError("Phone number 03xxxxxxxxx ya +923xxxxxxxxx ki tarah likhein.");
}

export function validPin(value: unknown) {
  return /^\d{4}$/.test(String(value ?? ""));
}

/** Only use this for a new or reset PIN. Login accepts legacy 4-digit PINs. */
export function secureNewPin(value: unknown) {
  const pin = String(value ?? "");
  return validPin(pin) && !/^(\d)\1{3}$/.test(pin) && pin !== "1234" && pin !== "4321";
}

// Supabase Auth deliberately rejects four-character passwords. The public
// credential remains a 4-digit PIN, while the actual Auth password is a
// deterministic high-entropy value available only to Edge Functions.
export async function assistantAuthPassword(memberId: string, pin: string) {
  const pepper = Deno.env.get("ASSISTANT_AUTH_PEPPER");
  if (!pepper) throw new Error("Assistant sign-in configuration is missing.");
  const material = new TextEncoder().encode(`${pepper}:${memberId}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", material);
  return `df-${Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

export function requestIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function requireUser(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Sign in zaroori hai.");
  const { data, error } = await serviceClient().auth.getUser(token);
  if (error || !data.user) throw new Error("Session khatam ho gaya. Dobara sign in karein.");
  return data.user;
}

export async function passwordSession(email: string, pin: string) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: pin }),
  });
  if (!response.ok) throw new Error("Assistant session nahi ban saka.");
  return response.json();
}
