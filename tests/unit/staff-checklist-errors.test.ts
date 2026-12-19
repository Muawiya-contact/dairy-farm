import { expect, it } from "vitest";
import { friendlyError } from "@/lib/errors";

it("explains unavailable checklist data in Roman Urdu", () => {
  for (const error of [
    { code: "PGRST205", message: "Could not find the table 'public.staff_task_templates' in the schema cache" },
    { code: "PGRST202", message: "Could not find the function public.staff_task_history_page in the schema cache" },
  ]) {
    expect(friendlyError(error)).toContain("Rozana kaam ka data abhi dastiyab nahi");
  }
});
