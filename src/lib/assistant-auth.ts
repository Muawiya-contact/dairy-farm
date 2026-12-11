import { getSupabase } from "./supabase";
import { assistantPinHelp, isSecureAssistantPin } from "./assistant-pin";

export function validatePin(pin: string) {
  return /^\d{4}$/.test(pin) ? null : "PIN bilkul 4 digits ka likhein.";
}

export function validateNewPin(pin: string) {
  return isSecureAssistantPin(pin) ? null : assistantPinHelp;
}

export async function assistantLogin(phone: string, pin: string) {
  const validation = validatePin(pin);
  if (validation) throw new RangeError(validation);
  const { data, error } = await getSupabase().functions.invoke("assistant-login", { body: { phone, pin } });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  const session = data?.session;
  if (!session?.access_token || !session?.refresh_token) throw new Error("Assistant session nahi mil saka.");
  const { error: sessionError } = await getSupabase().auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  if (sessionError) throw sessionError;
}

export async function changeAssistantPin(currentPin: string, newPin: string) {
  const currentError = validatePin(currentPin), nextError = validateNewPin(newPin);
  if (currentError || nextError) throw new RangeError(currentError ?? nextError ?? "PIN sahi nahi.");
  const { data, error } = await getSupabase().functions.invoke("assistant-change-pin", { body: { currentPin, newPin } });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
}
