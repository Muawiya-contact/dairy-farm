/**
 * The login credential is deliberately short, so reject the handful of PINs
 * that are trivial to guess. Existing assistants can still sign in with an
 * older PIN; this rule is enforced only when a PIN is created or changed.
 */
export function isSecureAssistantPin(value: string): boolean {
  if (!/^\d{4}$/.test(value)) return false;
  if (/^(\d)\1{3}$/.test(value)) return false;
  return value !== "1234" && value !== "4321";
}

export const assistantPinHelp = "4 digits ka PIN likhein; 0000, 1111, 1234 aur 4321 allowed nahi hain.";
