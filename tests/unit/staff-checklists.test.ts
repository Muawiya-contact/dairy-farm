import { expect, it } from "vitest";
import {
  daysSummary, formatTime12, historyCsv, lateLabel, taskGroup, templatePreview, validateTemplate, type StaffTaskTemplateInput,
} from "@/lib/staff-checklists";

const base: StaffTaskTemplateInput = { id: null, version: null, title: "Doodh", category: "doodh", staffId: "s1", dueTime: "05:00",
  daysOfWeek: 127, startDate: "2026-12-18", endDate: null, instructions: "", applyToToday: true };

it("groups tasks: late first, then by time of day", () => {
  expect(taskGroup({ status: "pending", is_late: true, due_time: "17:00:00" })).toBe("late");
  expect(taskGroup({ status: "done", is_late: false, due_time: "05:00:00" })).toBe("subah");
  expect(taskGroup({ status: "pending", is_late: false, due_time: "12:00:00" })).toBe("dopehr");
  expect(taskGroup({ status: "pending", is_late: false, due_time: "16:00:00" })).toBe("shaam");
});

it("formats time and late labels in simple words", () => {
  expect(formatTime12("00:05:00")).toBe("12:05 AM");
  expect(formatTime12("17:30")).toBe("5:30 PM");
  expect(lateLabel({ late_minutes: 40, carried_over: false, task_date: "2026-12-18" }, "2026-12-18")).toBe("40 min late");
  expect(lateLabel({ late_minutes: 120, carried_over: false, task_date: "2026-12-18" }, "2026-12-18")).toBe("2 ghanta late");
  expect(lateLabel({ late_minutes: 2000, carried_over: true, task_date: "2026-12-17" }, "2026-12-18")).toBe("Kal ka · 1 din late");
  expect(lateLabel({ late_minutes: 5000, carried_over: true, task_date: "2026-12-15" }, "2026-12-18")).toBe("3 din late");
});

it("describes weekday masks", () => {
  expect(daysSummary(127)).toBe("Roz");
  expect(daysSummary(1 | 16)).toBe("Pir, Juma");
  expect(templatePreview({ title: "Safai", workerName: "Ali", dueTime: "09:00", daysOfWeek: 127, startDate: "2026-12-18" }, "2026-12-18"))
    .toBe('Aaj se roz 9:00 AM Ali ke checklist mein "Safai" aayega.');
});

it("validates templates like the database does", () => {
  expect(validateTemplate(base, "2026-12-18")).toEqual({});
  expect(validateTemplate({ ...base, title: " ", staffId: "", daysOfWeek: 0 }, "2026-12-18")).toMatchObject({ title: expect.any(String), staffId: expect.any(String), daysOfWeek: expect.any(String) });
  expect(validateTemplate({ ...base, startDate: "2026-12-01" }, "2026-12-18").startDate).toBeDefined();
  expect(validateTemplate({ ...base, id: "x", startDate: "2026-12-01" }, "2026-12-18").startDate).toBeUndefined(); // edits keep old start
  expect(validateTemplate({ ...base, endDate: "2026-12-10" }, "2026-12-18").endDate).toBeDefined();
  expect(validateTemplate({ ...base, instructions: "x".repeat(501) }, "2026-12-18").instructions).toBeDefined();
});

it("CSV has a BOM, Roman Urdu headers and blocks formula injection", () => {
  const csv = historyCsv([{ id: "1", task_date: "2026-12-18", title: "=HYPERLINK(\"x\")", category: "safai", due_time: "09:00:00",
    assigned_staff_name: "Ali", assigned_staff_no: "W-0002", status: "done", completed_at: null, completed_by_staff_name: "Ali",
    skip_reason: null, note: null, was_late: true, reopened_count: 0, total_count: 1 }]);
  expect(csv.startsWith("\ufeff\"Din\",\"Kaam\"")).toBe(true);
  expect(csv).toContain("\"'=HYPERLINK(\"\"x\"\")\"");
  expect(csv).toContain("Mukammal (late)");
});
