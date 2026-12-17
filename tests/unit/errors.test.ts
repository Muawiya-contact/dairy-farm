import { describe, expect, it, vi } from "vitest";
import { friendlyError } from "../../src/lib/errors";

describe("friendly database errors", () => {
  it("maps database errors and named constraints", () => {
    expect(friendlyError({ message: "MONTH_LOCKED: October" })).toContain("maheena band");
    expect(friendlyError({ code: "23505", details: "Key already exists", message: "duplicate key violates unique constraint animals_active_tag_uq" })).toContain("tag ka janwar");
    expect(friendlyError({ message: "customer_rates_customer_id_effective_from_key" })).toContain("rate pehle se");
    expect(friendlyError({ message: "COUNT_REASON_REQUIRED: farq ki wajah likhein" })).toContain("wajah likhein");
    expect(friendlyError({ message: "REPORT_PERIOD_TOO_LONG" })).toContain("das saal");
    expect(friendlyError({ message: "CUSTOMER_PERIOD_BEFORE_OPENING_DATE" })).toContain("Opening date");
    expect(friendlyError({ message: "REPORT_PERIOD_INVALID" })).toContain("tareekh");
  });

  it("maps every new company-rate and statement error to Roman Urdu", () => {
    const codes = [
      "COMPANY_RATE_MISSING", "COMPANY_RATE_ALREADY_USED", "COMPANY_RATE_BAND_OVERLAP",
      "COMPANY_RATE_BAND_PRECISION", "COMPANY_RATE_MONTH_LOCKED", "COMPANY_RATE_BAND_IDENTITY_IMMUTABLE",
      "COMPANY_RATE_NOT_FOUND", "COMPANY_RATE_INVALID", "COMPANY_RATE_DATE_INVALID",
      "COMPANY_RATE_CUSTOMER_INVALID", "COMPANY_RATE_RESULT_INVALID", "COMPANY_RATE_BAND_INVALID",
      "COMPANY_RATE_SAVE_RESULT_INVALID", "COMPANY_REPRICE_INPUT_INVALID", "COMPANY_REPRICE_MONTH_LOCKED",
      "COMPANY_REPRICE_SETTLED_BILL", "COMPANY_STATEMENT_RANGE_INVALID", "COMPANY_STATEMENT_TOO_LARGE",
      "COMPANY_BILL_NOT_FOUND", "COMPANY_BILL_NOT_SETTLEABLE", "COMPANY_BILL_PAYMENT_DATE_INVALID",
      "COMPANY_BILL_ACCOUNT_INVALID", "COMPANY_BILL_EXCEEDS_BALANCE", "COMPANY_BILL_PAYMENT_INVALID",
      "COMPANY_BILL_PAYMENT_IMMUTABLE", "COMPANY_BILL_SETTLED_IMMUTABLE",
    ];
    for (const code of codes) expect(friendlyError({ message: code }), code).not.toBe("Kuch ghalat ho gaya. Dobara koshish karein.");
  });

  it("identifies offline, paused and expired sessions", () => {
    expect(friendlyError(new TypeError("Failed to fetch"))).toContain("Internet nahi");
    expect(friendlyError({ code: "AUTH_SIGNOUT_TIMEOUT" })).toContain("Bahar nikalne mein dair");
    expect(friendlyError({ code: "AUTH_SIGNOUT_FAILED" })).toContain("Bahar nikalne ki darkhwast");
    expect(friendlyError({ code: "SETTINGS_WRITE_TIMEOUT" })).toContain("save hua ya nahi");
    expect(friendlyError({ code: "SETTINGS_REQUEST_TIMEOUT" })).toContain("Data aane mein dair");
    expect(friendlyError({ status: 503, message: "Service unavailable" })).toContain("data abhi dastiyab nahi");
    expect(friendlyError({ status: 401 })).toContain("Dobara login");
    expect(friendlyError({ code: "PGRST116", message: "The result contains 0 rows" })).toContain("Reload karein");
    expect(friendlyError({ code: "PGRST205", message: "Could not find the table 'public.breeding_species_settings' in the schema cache" })).toContain("Database setup mukammal nahi");
    expect(friendlyError({ code: "PGRST202", message: "Could not find the function in the schema cache" })).toContain("Farm admin");
    expect(friendlyError(new Error("Supabase URL aur publishable key set nahi hain."))).toContain("data rabta set nahi");
    expect(friendlyError(new Error("Is phone number ke saath assistant pehle se maujood hai."))).toContain("assistant pehle se maujood");
  });

  it("warns users to confirm a timed-out write before retrying", () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    expect(friendlyError(timeout)).toContain("save hua ya nahi");
    expect(friendlyError(timeout)).toContain("dobara koshish karein");
  });

  it("explains invitation and password setup failures", () => {
    expect(friendlyError({ code: "weak_password" })).toContain("Mazboot password");
    expect(friendlyError({ code: "otp_expired" })).toContain("link expire");
    expect(friendlyError({ code: "email_address_not_authorized" })).toContain("email bhejne ki setting");
  });

  it("explains inventory restrictions in Roman Urdu", () => {
    expect(friendlyError({ message: "INVENTORY_NOT_ALLOWED" })).toContain("Sirf farm ka maalik");
    expect(friendlyError({ message: "INVENTORY_UNIT_MISMATCH" })).toContain("tabdeel nahi ho sakti");
    expect(friendlyError({ message: "INVENTORY_INSUFFICIENT_STOCK" })).toContain("stock zero se kam");
    expect(friendlyError({ message: "INVENTORY_MOVEMENT_IMMUTABLE" })).toContain("nayi durustgi darj karein");
    expect(friendlyError({ message: "EXPENSE_LINK_IMMUTABLE" })).toContain("stock ki khareed se jura kharcha");
  });

  it("shows permission failures safely without triggering the dev error overlay", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(friendlyError({ code: "42501", message: "permission denied for table inventory_items" })).toContain("ijazat nahi");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("hides unknown database details and logs once", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("private database details");
    expect(friendlyError(error)).toBe("Kuch ghalat ho gaya. Dobara koshish karein.");
    expect(friendlyError(error)).not.toContain("private");
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
