import { getSupabase } from "./supabase";
import type { Database } from "./database.types";
import { pdfTrackingUrl, getPdfLogoFormat, loadPdfDeveloperLogo, loadPdfDeveloperQr, loadPdfLogo, addPdfDocumentFooter, formatPdfPrintTimestamp } from "./pdf-brand";
import { installPdfFonts } from "./pdf/fonts";
import {
  needsPdfSectionPageBreak, nextPdfSectionYAfterEmptyState,
  PDF_EMPTY_SECTION_MINIMUM_HEIGHT_MM, PDF_FOOTER_RESERVE_MM, PDF_PAGE_CONTENT_TOP_MM, PDF_TABLE_SECTION_MINIMUM_HEIGHT_MM,
} from "./pdf/layout";
import { getSettings } from "./settings";

type Table = keyof Database["public"]["Tables"];

export const DATASETS: { table: Table; label: string; key: string; columns: string[] }[] = [
  { table: "animals", label: "Janwar", key: "id", columns: ["id", "tag", "name", "species", "breed", "sex", "category", "birth_date", "arrival_date", "estimated_age_months_at_arrival", "mother_id", "sire", "source", "purchase_date", "purchase_price", "seller_name", "purchase_location", "photo_path", "milking_status", "life_status", "exit_date", "exit_reason", "sale_price", "notes", "created_at", "updated_at"] },
  { table: "inseminations", label: "Nasl kashi", key: "id", columns: ["id", "animal_id", "service_date", "semen_type", "semen_name", "semen_batch", "technician", "ultrasound_due", "ultrasound_due_override", "ultrasound_date", "ultrasound_result", "checkup_due", "checkup_due_override", "checkup_date", "checkup_result", "dry_off_due", "dry_off_due_override", "dry_off_date", "calving_due", "calving_due_override", "status", "abortion_date", "notes", "created_at", "updated_at"] },
  { table: "animal_care_tasks", label: "Animal care reminders", key: "id", columns: ["id", "animal_id", "category", "title", "due_date", "notes", "completed_date", "completion_notes", "created_at", "updated_at"] },
  { table: "calvings", label: "Bachay ki paidaish", key: "id", columns: ["id", "animal_id", "calving_date", "insemination_id", "outcome", "calf_id", "ease_score", "notes", "created_at"] },
  { table: "calving_offspring", label: "Har bacha", key: "id", columns: ["id", "calving_id", "birth_order", "outcome", "animal_id", "sex", "tag_at_birth", "birth_weight_kg", "notes", "created_at"] },
  { table: "health_events", label: "Sehat", key: "id", columns: ["id", "animal_id", "event_date", "kind", "title", "medicine", "vet", "cost", "next_due_date", "expense_id", "notes", "created_at"] },
  { table: "health_event_details", label: "Malik ke vet details", key: "health_event_id", columns: ["health_event_id", "symptoms", "diagnosis", "severity", "current_condition", "medicine_type", "dosage", "route", "treatment_start_date", "treatment_end_date"] },
  { table: "health_event_attachments", label: "Private veterinary attachments", key: "id", columns: ["id", "health_event_id", "storage_path", "file_name", "content_type", "size_bytes", "created_at"] },
  { table: "milk_shifts", label: "Doodh ki shifts", key: "id", columns: ["id", "milk_date", "shift", "total_litres", "mode", "fat_percent", "snf_percent", "lr", "temperature_c", "notes", "created_at", "updated_at"] },
  { table: "animal_milk", label: "Har janwar ka doodh", key: "id", columns: ["id", "shift_id", "animal_id", "litres"] },
  { table: "milk_deliveries", label: "Doodh ki delivery", key: "id", columns: ["id", "delivery_date", "shift", "customer_id", "litres", "rate", "amount", "created_at"] },
  { table: "milk_dispositions", label: "Doodh ka istemal aur waste", key: "id", columns: ["id", "milk_date", "shift_id", "disposition_type", "category", "litres", "recipient", "note", "created_by", "created_at", "updated_at"] },
  { table: "customers", label: "Customers", key: "id", columns: ["id", "name", "phone", "kind", "free_reason", "is_local", "default_morning", "default_noon", "default_evening", "opening_balance", "opening_date", "active", "sort_order", "notes", "created_at"] },
  { table: "customer_balance_adjustments", label: "Customer ke purane Khata adjustments", key: "id", columns: ["id", "customer_id", "adjustment_date", "balance_change", "reason", "created_at", "actor_id"] },
  { table: "customer_rates", label: "Doodh ke rate", key: "id", columns: ["id", "customer_id", "rate", "effective_from"] },
  { table: "company_bills", label: "Company bills", key: "id", columns: ["id", "customer_id", "from_date", "to_date", "litres", "amount", "notes", "created_at"] },
  { table: "payments", label: "Wusooli", key: "id", columns: ["id", "customer_id", "payment_date", "amount", "kind", "method", "account_id", "delivery_id", "note", "revision", "created_at"] },
  { table: "payment_audit", label: "Wusooli corrections", key: "id", columns: ["id", "payment_id", "customer_id", "action", "before_row", "after_row", "reason", "actor_id", "changed_at"] },
  { table: "cash_counts", label: "Cash counts", key: "id", columns: ["id", "account_id", "count_date", "counted_amount", "expected_balance", "difference", "reason", "created_at"] },
  { table: "expenses", label: "Kharchay", key: "id", columns: ["id", "expense_date", "category_id", "amount", "account_id", "received_by", "staff_id", "salary_period_id", "quantity", "unit", "note", "revision", "created_at"] },
  { table: "expense_audit", label: "Kharcha corrections", key: "id", columns: ["id", "request_id", "expense_id", "before_row", "after_row", "reason", "actor_id", "changed_at"] },
  { table: "expense_categories", label: "Kharchay ki qisamain", key: "id", columns: ["id", "name", "is_farm_cost", "is_salary", "active", "sort_order"] },
  { table: "other_income", label: "Doosri aamdani", key: "id", columns: ["id", "income_date", "kind", "amount", "account_id", "animal_id", "note", "created_at"] },
  { table: "transfers", label: "Account transfer", key: "id", columns: ["id", "transfer_date", "from_account_id", "to_account_id", "amount", "note", "created_by", "created_at"] },
  { table: "accounts", label: "Accounts", key: "id", columns: ["id", "name", "kind", "is_farm_cash", "is_owner", "opening_balance", "opening_date", "active", "sort_order", "created_at"] },
  { table: "staff", label: "Staff", key: "id", columns: ["id", "name", "role", "monthly_salary", "phone", "active", "created_at", "updated_at"] },
  { table: "salary_periods", label: "Mahwari tankhwah", key: "id", columns: ["id", "staff_id", "salary_month", "agreed_amount", "created_at"] },
  { table: "month_locks", label: "Band maheenay", key: "month", columns: ["month", "locked_at", "note"] },
  { table: "month_lock_events", label: "Maheena band faislay", key: "id", columns: ["id", "month", "action", "reason", "actor_id", "created_at"] },
  { table: "settings", label: "Farm settings", key: "id", columns: ["id", "farm_name", "owner_name", "contact_phone", "go_live_date", "default_milk_rate", "ultrasound_days", "checkup_days", "dry_off_days", "calving_days", "fresh_days", "whatsapp_footer", "farm_logo_data"] },
  { table: "historical_records", label: "Purana record", key: "source_key", columns: ["source_key", "kind", "record_date", "source_label", "canonical_label", "customer_id", "source_workbook", "source_sheet", "source_cell", "source_file_sha256", "row_sha256", "litres", "charged_rs", "paid_rs", "remaining_rs", "farm_debit_rs", "home_debit_rs", "daily_credit_rs", "details", "flags", "imported_at"] },
];

export const REPORTS = [
  { name: "customer_month_report", label: "Customer ka maheena", columns: ["name", "kind", "litres", "amount", "previous_balance", "total", "paid", "discount", "refund", "balance_adjustment", "balance"] },
  { name: "expense_month_report", label: "Maheene ke kharchay", columns: ["label", "category", "staff_name", "is_farm_cost", "amount"] },
  { name: "milk_month_summary", label: "Doodh ka khulasa", columns: ["produced", "sold_litres", "free_litres", "delivered", "difference", "company_slip_litres"] },
  { name: "pnl_month", label: "Aamdani aur kharcha", columns: ["milk_income", "other_income", "total_income", "farm_expenses", "personal_expenses", "profit"] },
] as const;

export const BREEDING_COLUMNS = ["tag", "name", "service_date", "semen_type", "semen_name", "semen_batch", "technician", "ultrasound_due", "ultrasound_due_override", "ultrasound_date", "ultrasound_result", "checkup_due", "checkup_due_override", "checkup_date", "checkup_result", "dry_off_date", "dry_off_due", "dry_off_due_override", "calving_due", "calving_due_override", "calving_date", "offspring_summary", "ease_score", "status", "abortion_date", "notes"];

const COLUMN_LABELS: Record<string, string> = {
  section: "Report ka hissa", farm_name: "Farm ka naam", generated_at: "Tayyar karne ki tareekh",
  metric: "Hisaab ki mad", amount_rs: "Raqam (Rs)", source: "Zariya", classification: "Farm ya ghar / zaati",
  entries: "Entries ki tadaad", line: "Hisaab ki mad", treatment: "Hisaab ka tareeqa",
  account_name: "Account ka naam", account_kind: "Account ki qism", opening_balance: "Shuru ka baqaya (Rs)",
  money_received: "Wasooli (Rs)", money_paid: "Adaigi (Rs)", transfers_in: "Andar transfer (Rs)",
  transfers_out: "Bahar transfer (Rs)", closing_balance: "Aakhri baqaya (Rs)", customer: "Customer",
  opening_added: "Naya shuruati baqaya (Rs)", charges: "Bill (Rs)", payments: "Wasooli (Rs)",
  balance_adjustment: "Purana Khata (+/-) (Rs)", balance_adjustments: "Purana Khata (+/-) (Rs)",
  discounts: "Riayat (Rs)", refunds: "Wapsi (Rs)", paid_amount: "Ada shuda (Rs)",
  outstanding_amount: "Baqi (Rs)", bucket_start: "Muddat ki tareekh", net_profit: "Farm munafa / nuqsan (Rs)",
  customer_collections: "Wapsi minus kar ke wasooli (Rs)", cash_paid: "Ada ki gayi raqam (Rs)",
  income_date: "Tareekh", animal_tag: "Janwar ka tag", entry_date: "Tareekh", entry_kind: "Harkat ki qism",
  money_in: "Raqam aayi (Rs)", money_out: "Raqam gayi (Rs)", ref_id: "Record ID", details: "Tafseel",
  source_key: "Source ID", source_label: "Purana naam / tafseel", canonical_label: "Ab ka naam", source_workbook: "Asal workbook",
  source_sheet: "Asal sheet", source_cell: "Asal cell", record_date: "Tareekh",
  source_file_sha256: "Workbook SHA-256", row_sha256: "Entry SHA-256",
  charged_rs: "Doodh ki raqam (Rs)", paid_rs: "Wusooli (Rs)", remaining_rs: "Sheet ka baqaya (Rs)",
  farm_debit_rs: "Farm kharcha (Rs)", home_debit_rs: "Ghar kharcha (Rs)", daily_credit_rs: "Roz ki aamdani (Rs)",
  flags: "Jaanch ke nishan", imported_at: "Import ka waqt",
  id: "ID", tag: "Tag", name: "Naam", animal_id: "Janwar ID", animal_name: "Janwar ka naam", customer_id: "Customer ID",
  phone: "Phone",
  arrival_date: "Farm par aane ki tareekh", purchase_date: "Kharid ki tareekh", seller_name: "Bechne wala", purchase_location: "Kharid ki jagah",
  life_status: "Farm ki haalat", milking_status: "Doodh ki haalat", transaction_date: "Len-den ki tareekh", transaction_kind: "Len-den ki qism",
  counterparty: "Doosri taraf", transaction_reason: "Wajah", event_date: "Waqia ki tareekh", title: "Waqia", vet: "Vet",
  next_due_date: "Agli due tareekh", calving_due_source: "Paidaish tareekh ka zariya", month: "Maheena", rank: "Darja",
  event_type: "Entry ki qism", quarter: "Udder quarter", cmt: "CMT", condition: "Quarter ki haalat", scope: "Mastitis ka hissa",
  voided: "Case ki haalat", version: "Version",
  mother_tag: "Maa ka tag", mother_name: "Maa ka naam", calf_tag: "Bachay ka tag", calf_sex: "Bachay ki jins",
  calf_outcome: "Bachay ka nateeja", calving_outcome: "Paidaish ka nateeja",
  service_date: "Tukhm rezi ki tareekh", semen_type: "Semen qism", semen_name: "Semen naam", semen_batch: "Semen batch / bull ID",
  offspring_summary: "Bachon ka record", birth_order: "Paidaish ka number", outcome: "Nateeja", tag_at_birth: "Paidaish ka tag", birth_weight_kg: "Paidaish ka wazan (kg)", ease_score: "Paidaish ki mushkil (1-5)",
  checkup_due: "Checkup ki mutawaqqa tareekh", checkup_date: "Checkup ki tareekh",
  checkup_due_type: "Checkup tareekh ka zariya",
  dry_off_due: "Khushk hone ki mutawaqqa tareekh", dry_off_date: "Asal khushk hone ki tareekh", calving_due: "Bachay ki mutawaqqa tareekh",
  dry_off_due_type: "Doodh band tareekh ka zariya", calving_due_type: "Paidaish tareekh ka zariya",
  calving_date: "Bachay ki paidaish ki tareekh", ultrasound_date: "Ultrasound ki tareekh",
  cycle: "Cycle", breeding: "AI / Breeding", dry_off: "Dry-off", calving: "Calving", calves: "Calves",
  ultrasound_due: "Ultrasound ki mutawaqqa tareekh", ultrasound_due_type: "Ultrasound tareekh ka zariya", ultrasound_result: "Ultrasound ka nateeja",
  ultrasound_due_override: "Ultrasound ki manually set tareekh", checkup_due_override: "Checkup ki manually set tareekh",
  dry_off_due_override: "Khushk hone ki manually set tareekh", calving_due_override: "Paidaish ki manually set tareekh",
  checkup_result: "Checkup ka nateeja", abortion_date: "Hamla zaya ki tareekh",
  symptoms: "Symptoms", diagnosis: "Vet ki darj tashkhees", severity: "Darj shiddat", current_condition: "Maujooda haalat",
  medicine: "Medicine / vaccine product", medicine_type: "Medicine ki qisam", dosage: "Vet ki darj dose", route: "Dene ka tareeqa",
  treatment_start_date: "Treatment shuru", treatment_end_date: "Treatment khatam", treatment_range: "Treatment ki muddat",
  health_event_id: "Health event ID", storage_path: "Private file path", file_name: "File name", content_type: "File type", size_bytes: "File size (bytes)",
  status: "Haalat", notes: "Notes", note: "Note", milk_date: "Doodh ki tareekh",
  delivery_date: "Delivery ki tareekh", litres: "Doodh (L)", total_litres: "Kul doodh (L)",
  disposition_type: "Doodh ka istemal", farm_use_litres: "Ghar / farm use (L)",
  report_date: "Tareekh", opening_litres: "Pichla balance (L)", produced_litres: "Naya doodh (L)",
  available_litres: "Kul available (L)", charity_litres: "Charity (L)",
  wasted_litres: "Zaya doodh (L)", milk_hold_litres: "Milk hold (L)", treatment_hold_litres: "Milk hold (L)", waste_reason: "Waste ki wajah", closing_litres: "Aakhir balance (L)",
  animal_or_scope: "Janwar / hissa", hold_through: "Hold aakhri din", customer_kind: "Customer ki qism",
  milk_shift: "Shift", khata_litres: "Khata sale (L)", cash_litres: "Cash sale (L)",
  fat_percent: "Fat (%)", snf_percent: "SNF (%)", lr: "LR", temperature_c: "Temperature (°C)",
  shifts: "Shifts ki tadaad", fat: "Fat (%)", fat_coverage: "Fat coverage (shifts)",
  snf: "SNF (%)", snf_coverage: "SNF coverage (shifts)", lr_coverage: "LR coverage (shifts)",
  temperature: "Temperature (°C)",
  allocated_litres: "Kul allocated (L)", remaining_litres: "Baqi doodh (L)",
  variance_litres: "Milan ka farq (L)",
  khata_delivery_amount: "Khata delivery (Rs)", company_bill_amount: "Company bill (Rs)",
  khata_amount: "Khata billed (Rs)", cash_sale_amount: "Cash sale (Rs)", total_sales_amount: "Kul milk sales (Rs)",
  cash_received: "Wasooli ki tareekh par received (Rs)", galla_cash_received: "Cash sale Galla credit (Rs)",
  outstanding_khata_amount: "Aakhir Khata baqaya (Rs)", free_details: "Muft doodh tafseel",
  farm_use_details: "Ghar / farm use tafseel", waste_details: "Waste tafseel",
  morning_litres: "Subah (L)", noon_litres: "Dopehr (L)", evening_litres: "Shaam (L)",
  outstanding: "Aakhir baqaya (Rs)", recorded_days: "Record walay din",
  amount: "Raqam (Rs)", cost: "Kharcha (Rs)", purchase_price: "Kharid qeemat (Rs)",
  sale_price: "Farokht qeemat (Rs)", exit_date: "Ikhtitam ki tareekh",
  exit_reason: "Ikhtitam ki wajah", birth_date: "Paidaish ki tareekh", breed: "Nasl",
  sex: "Jins", category: "Qism / group", species: "Janwar ki qism",
  previous_balance: "Pichla baqaya (Rs)", total: "Kul raqam (Rs)", paid: "Wusooli (Rs)", charged: "Kul raqam (Rs)",
  discount: "Riayat (Rs)", refund: "Advance wapas (Rs)", balance: "Baqaya (Rs)", label: "Tafseel",
  produced: "Paida hua doodh (L)", sold_litres: "Farokht (L)",
  free_litres: "Muft doodh (L)", delivered: "Diya gaya doodh (L)",
  difference: "Farq", company_slip_litres: "Company parchi doodh (L)",
  milk_income: "Doodh ki aamdani (Rs)", other_income: "Doosri aamdani (Rs)",
  total_income: "Kul aamdani (Rs)", farm_expenses: "Farm kharchay (Rs)",
  personal_expenses: "Zaati kharchay (Rs)", profit: "Munafa ya nuqsan (Rs)",
  staff_name: "Mulazim ka naam", is_farm_cost: "Farm ka kharcha",
  salary_period_id: "Tankhwah maheena ID", salary_month: "Tankhwah ka maheena",
  agreed_amount: "Tay shuda tankhwah (Rs)",
  technician: "Technician", sort_order: "Tarteeb", kind: "Qism", is_owner: "Maalik ka account",
  is_farm_cash: "Farm Galla account", created_by: "Darj karne wala user ID",
  direction: "Harkat ki qism", net_amount: "Deposits minus withdrawals (Rs)",
  total_withdrawals: "Kul owner withdrawals (Rs)", total_deposits: "Kul owner deposits (Rs)",
  withdrawal_count: "Withdrawals ki tadaad", deposit_count: "Deposits ki tadaad",
  owner_account_name: "Maalik ka account", farm_account_name: "Farm account",
  transfer_date: "Tareekh", recorded_by: "Darj karne wala user ID",
  is_local: "Local customer", active: "Chalu",
  item: "Tafseel", value: "Raqam", period_balance_change: "Baqaya farq (Rs)",
  expense_date: "Kharcha ki tareekh", account: "Paisa kis account se nikla", received_by: "Raqam lene wala",
  description: "Tafseel", expense_type: "Kharcha ki qism", recipient: "Naam / recipient",
  entry_count: "Entries ki tadaad", total_expenses: "Kul kharcha (Rs)", home_expenses: "Ghar ka kharcha (Rs)",
  total_amount: "Kul raqam (Rs)", report_period: "Report ki muddat", pdf_date: "PDF ki tareekh",
  item_name: "Item", category_name: "Category", stock_unit: "Stock unit",
  opening_stock: "Opening stock", opening_entries_in: "Initial stock added",
  purchases_in: "Purchased stock", usage_out: "Stock used / issued",
  adjustment_in: "Positive adjustments", adjustment_out: "Negative adjustments",
  wastage_out: "Wastage", closing_stock: "Closing stock", current_stock: "Current stock",
  current_status: "Current status", total_quantity: "Quantity", transaction_count: "Transactions",
  movement_date: "Movement date", movement_type: "Movement type", entered_quantity: "Entered quantity",
  entered_unit: "Entered unit", quantity_delta: "Stock change", running_balance_after: "Balance after movement",
  unit_rate: "Unit purchase rate (Rs)", expense_id: "Kharcha reference",
  supplier: "Supplier", reference: "Invoice / reference", batch_code: "Batch", expiry_date: "Expiry date",
  purpose: "Purpose", reason: "Reason",
  contact_phone: "Farm contact number",
  counted_amount: "Gini hui cash (Rs)", expected_balance: "Hisaab ke mutabiq (Rs)",
  before_row: "Purani entry (JSON)", after_row: "Nayi entry (JSON)",
  changed_at: "Badalne ka waqt", actor_id: "Badalne wala user ID",
};

const INVENTORY_REPORT_COLUMN_LABELS: Record<string, string> = {
  detail: "Tafseel", value: "Jawab", item_name: "Samaan", category_name: "Qism", stock_unit: "Stock ka paimana",
  base_unit: "Stock ka paimana", received_date: "Aaya", received_quantity: "Aaya qty", used_quantity: "Istemaal",
  wasted_quantity: "Zaya", expiry_state: "Miyaad ki haalat",
  remaining_quantity: "Baqaya", usable_quantity: "Qabil-e-istemaal", expired_quantity: "Miyaad guzri miqdaar",
  alert_status: "Haalat",
  opening_stock: "Shuru ka stock", opening_entries_in: "Ibtidai stock ka izafa", purchases_in: "Kharida hua stock",
  usage_out: "Istemaal / diya hua stock", adjustment_in: "Stock mein izafa", adjustment_out: "Stock mein kami",
  wastage_out: "Zaya stock", closing_stock: "Aakhir ka stock", purchase_amount: "Kharid ki raqam (Rs)",
  current_stock: "Maujooda stock", current_status: "Maujooda haalat", total_quantity: "Miqdaar",
  transaction_count: "Dafaon ki tadaad", movement_date: "Harkat ki tareekh", movement_type: "Harkat ki qism",
  entered_quantity: "Darj miqdaar", entered_unit: "Darj unit", quantity_delta: "Stock mein farq",
  running_balance_after: "Harkat ke baad baqaya", unit_rate: "Kharid rate (Rs)",
  total_amount: "Kharid ki raqam (Rs)", account_name: "Galla account", expense_id: "Kharcha ka hawala",
  staff_name: "Mulazim / istemal", supplier: "Dukandaar", reference: "Bill / hawala",
  batch_code: "Batch", expiry_date: "Khatam hone ki tareekh", purpose: "Maqsad", reason: "Wajah", note: "Note",
  actor_id: "Darj karne wala user ID",
};
const INVENTORY_REPORT_TITLES = new Set([
  "Inventory Report", "Stock ki Report", "Report ki tafseel", "Har samaan ka stock baqaya",
  "Mulazim ke mutabiq istemal", "Stock ki harkat", "Batch aur miyaad",
]);

export function columnLabel(column: string, title = ""): string {
  if (INVENTORY_REPORT_TITLES.has(title) && INVENTORY_REPORT_COLUMN_LABELS[column]) return INVENTORY_REPORT_COLUMN_LABELS[column];
  const auditLabels: Record<string, string> = { month: "Maheena", action: "Faisla", reason: "Wajah", created_at: "Waqt" };
  if (title === "Maheena band faislay" && auditLabels[column]) return auditLabels[column];
  if (column === "category" && (title === "Category ke mutabiq" || title === "Tafseeli entries")) return "Category";
  if (column === "category" && (title === "Darj qism ke mutabiq kharchay" || title === "Kharchay ki tafseel")) return "Qism";
  if (column === "cash_received" && title === "Maali rujhan") return "Wasooli (Rs)";
  if (column === "difference" && title === "Cash counts") return "Farq (Rs)";
  if (column === "difference" && title === "Doodh ka khulasa") return "Farq (L)";
  return COLUMN_LABELS[column] ?? column.replaceAll("_", " ");
}

export const displayCell = (value: unknown): string =>
  value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);

export function csvCell(value: unknown): string {
  if (value == null) return "";
  const raw = displayCell(value);
  // Spreadsheet software treats these prefixes as formulas, even inside quoted CSV cells.
  const safe = typeof value === "string" && /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toCsv(columns: string[], rows: Record<string, unknown>[], title = ""): string {
  return "\uFEFF" + [columns.map((column) => csvCell(columnLabel(column, title))).join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(","))].join("\r\n") + "\r\n";
}

export async function fetchDataset(dataset: (typeof DATASETS)[number]): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await getSupabase().from(dataset.table).select("*").order(dataset.key).range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
    if (!data || data.length < 1000) return rows;
  }
}

export async function fetchReport(name: (typeof REPORTS)[number]["name"], month: string): Promise<Record<string, unknown>[]> {
  const { data, error } = await getSupabase().rpc(name, { p_month: `${month}-01` });
  if (error) throw error;
  return (data ?? []) as Record<string, unknown>[];
}

export function offspringSummary(children: Record<string, unknown>[], animalById: Map<unknown, Record<string, unknown>>): string {
  return children.map((child) => {
    const birthTag = String(child.tag_at_birth ?? "");
    const currentTag = animalById.get(child.animal_id)?.tag;
    const tag = typeof currentTag === "string" ? currentTag : birthTag;
    const details = [child.outcome === "alive" ? "Zinda" : "Paidaish par wafat"];
    if (child.sex === "female" || child.sex === "male") details.push(child.sex === "female" ? "Mada" : "Nar");
    if (tag) details.push(`Tag: ${tag}${birthTag && birthTag !== tag ? ` (paidaish: ${birthTag})` : ""}`);
    if (child.birth_weight_kg != null) details.push(`${child.birth_weight_kg} kg`);
    if (child.notes) details.push(String(child.notes));
    return `${child.birth_order}: ${details.join(" · ")}`;
  }).join("; ");
}

export async function fetchBreedingRegister(): Promise<Record<string, unknown>[]> {
  const animalTable = DATASETS.find((item) => item.table === "animals")!;
  const breedingTable = DATASETS.find((item) => item.table === "inseminations")!;
  const calvingTable = DATASETS.find((item) => item.table === "calvings")!;
  const offspringTable = DATASETS.find((item) => item.table === "calving_offspring")!;
  const [animals, breedings, calvings, offspring] = await Promise.all([
    fetchDataset(animalTable), fetchDataset(breedingTable), fetchDataset(calvingTable), fetchDataset(offspringTable),
  ]);
  const animalById = new Map(animals.map((animal) => [animal.id, animal]));
  const calvingByBreeding = new Map(calvings.map((calving) => [calving.insemination_id, calving]));
  const offspringByCalving = new Map<string, Record<string, unknown>[]>();
  for (const child of offspring) {
    const key = String(child.calving_id);
    const group = offspringByCalving.get(key) ?? [];
    group.push(child);
    offspringByCalving.set(key, group);
  }
  return breedings.map((breeding) => {
    const animal = animalById.get(breeding.animal_id);
    const calving = calvingByBreeding.get(breeding.id);
    const children = (calving ? offspringByCalving.get(String(calving.id)) ?? [] : []).sort((a, b) => Number(a.birth_order) - Number(b.birth_order));
    return { ...breeding, tag: animal?.tag ?? "", name: animal?.name ?? "", calving_date: calving?.calving_date ?? null,
      ease_score: calving?.ease_score ?? null,
      offspring_summary: offspringSummary(children, animalById),
    };
  });
}

export function downloadFile(filename: string, content: string, mime: string): void {
  downloadBlob(filename, new Blob([content], { type: mime }));
}

export function downloadBlob(filename: string, blob: Blob): boolean {
  const isPdf = filename.toLowerCase().endsWith(".pdf")
    || blob.type.split(";")[0]?.trim().toLowerCase() === "application/pdf";
  if (typeof window !== "undefined" && isPdf) {
    const event = new CustomEvent("dairy:pdf-preview", {
      detail: { filename, blob },
      cancelable: true,
    });
    if (!window.dispatchEvent(event)) return true;
  }
  downloadBlobImmediately(filename, blob);
  return false;
}

/** Download a file without opening the PDF preview flow. */
export function downloadBlobImmediately(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ExportFormat = "csv" | "xlsx" | "pdf";

export type PdfSection = {
  title: string;
  columns: string[];
  rows: Record<string, unknown>[];
  repeatColumns?: string[];
  orientation?: "landscape";
};

const pdfNumericColumn = /(amount|money|balance|cash|payment|profit|expense|income|charge|paid|litres?|quantity|stock|count|entries|days|weight|rate|price|opening|closing|total|variance|difference|withdrawals|deposits|payable|receivable)/i;
const pdfConclusionLabel = /^(?:kul\b|grand\s+total\b|total\b|majmua\b|net\b|aakhir\b|closing\b|reconciliation\s+farq\b)|\b(?:profit|munafa|nuqsan)\b/i;

/** Keep long numeric values readable in PDF tables while preserving prepared labels and money strings. */
export function formatPdfCell(value: unknown, column = ""): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 }).format(value);
  }
  if (typeof value === "string" && pdfNumericColumn.test(column) && /^[+-]?\d+(?:\.\d+)?$/.test(value.trim())) {
    return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 }).format(Number(value));
  }
  return displayCell(value);
}

/** Identify actual totals and the closing line of summary sections, never ordinary last data rows. */
export function pdfConclusionRowIndexes(section: PdfSection): Set<number> {
  const indexes = new Set<number>();
  section.rows.forEach((row, index) => {
    if (row.is_grand_total === true || row.is_total === true) indexes.add(index);
    const labels = ["item", "metric", "line", "label", "detail"]
      .map((key) => row[key]).filter((value): value is string => typeof value === "string");
    if (labels.some((label) => pdfConclusionLabel.test(label.trim()))) indexes.add(index);
  });
  return indexes;
}

export async function buildXlsx(title: string, columns: string[], rows: Record<string, unknown>[]): Promise<Uint8Array<ArrayBuffer>> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(title.slice(0, 31).replace(/[\\/?*\[\]:]/g, " "));
  sheet.addRow(columns.map((column) => columnLabel(column, title)));
  for (const row of rows) sheet.addRow(columns.map((column) => typeof row[column] === "object" ? displayCell(row[column]) : row[column] ?? ""));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  columns.forEach((column, index) => { sheet.getColumn(index + 1).width = Math.min(35, Math.max(14, columnLabel(column, title).length + 3)); });
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as unknown as ArrayBuffer);
}

export async function buildPdf(title: string, columns: string[], rows: Record<string, unknown>[], farmName: string): Promise<Uint8Array<ArrayBuffer>> {
  return buildPdfReport(title, [{ title, columns, rows }], farmName);
}

/**
 * A single document can contain a financial summary followed by its supporting
 * customer and expense rows. This keeps a shared period report auditable
 * instead of presenting only headline totals.
 */
export async function buildPdfReport(title: string, sections: PdfSection[], farmName: string): Promise<Uint8Array<ArrayBuffer>> {
  const reportSlug = reportSlugFor(title);
  const [{ jsPDF }, { autoTable }, logo, developerLogo] = await Promise.all([
    import("jspdf"), import("jspdf-autotable"), loadPdfLogo(), loadPdfDeveloperLogo(),
  ]);
  // Table-only exports are also used by the offline test harness. A missing
  // Settings row must not prevent a readable document from being generated.
  const settings = await getSettings().catch(() => null);
  const landscape = sections.some((section) => section.orientation === "landscape" || section.columns.length > 9);
  const pdf = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "mm", format: "a4" });
  await installPdfFonts(pdf);
  const trackingUrl = pdfTrackingUrl(reportSlug);
  const developerQr = await loadPdfDeveloperQr(trackingUrl);
  const printedAt = formatPdfPrintTimestamp();
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 13;
  const reportFarmName = settings?.farm_name || farmName;
  const owner = [settings?.owner_name, settings?.contact_phone].filter(Boolean).join(" · ");
  const headerPages = new Set<number>();
  const drawHeader = () => {
    const page = pdf.getNumberOfPages();
    if (headerPages.has(page)) return;
    pdf.setPage(page);
    headerPages.add(page);
    pdf.addImage(logo, getPdfLogoFormat(), margin, 11, 12, 12);
    pdf.setFont("BricolageGrotesque", "extrabold"); pdf.setTextColor(23, 41, 28); pdf.setFontSize(17);
    pdf.text(reportFarmName, margin + 16, 17);
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(87, 99, 91);
    if (owner) pdf.text(`Maalik: ${owner}`, margin + 16, 22);
    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(11); pdf.setTextColor(29, 70, 38);
    pdf.text(localPdfTitle(title), width - margin, 16, { align: "right" });
    pdf.setFont("NotoSans", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(50, 62, 53);
    pdf.text(pdfPeriod(title), width - margin, 21, { align: "right" });
    pdf.setDrawColor(29, 70, 38); pdf.setLineWidth(0.7); pdf.line(margin, 28, width - margin, 28);
  };
  drawHeader();
  let cursorY = PDF_PAGE_CONTENT_TOP_MM;
  for (const section of sections) {
    const minimumSectionHeight = section.rows.length
      ? PDF_TABLE_SECTION_MINIMUM_HEIGHT_MM
      : PDF_EMPTY_SECTION_MINIMUM_HEIGHT_MM;
    if (needsPdfSectionPageBreak(cursorY, height, minimumSectionHeight)) {
      pdf.addPage();
      drawHeader();
      cursorY = PDF_PAGE_CONTENT_TOP_MM;
    }
    pdf.setFont("NotoSans", "bold"); pdf.setFontSize(10); pdf.setTextColor(29, 70, 38);
    pdf.text(localPdfTitle(section.title), margin, cursorY);
    if (!section.rows.length) {
      pdf.setFont("NotoSans", "normal"); pdf.setFontSize(8); pdf.setTextColor(90, 100, 93);
      pdf.setDrawColor(214, 205, 181); pdf.setLineDashPattern([1, 1], 0);
      pdf.roundedRect(margin, cursorY + 3, width - margin * 2, 12, 2, 2, "S"); pdf.setLineDashPattern([], 0);
      pdf.text("Is hissay mein koi record nahi mila.", margin + 4, cursorY + 10);
      cursorY = nextPdfSectionYAfterEmptyState(cursorY);
      continue;
    }
    const conclusionRows = pdfConclusionRowIndexes(section);
    autoTable(pdf, {
      startY: cursorY + 3, head: [section.columns.map((column) => columnLabel(column, section.title))],
      body: section.rows.map((row) => section.columns.map((column) => formatPdfCell(row[column], column))),
      styles: { font: "NotoSans", fontSize: 7.4, cellPadding: 1.45, overflow: "linebreak", lineColor: [226, 229, 223], lineWidth: 0.15 },
      headStyles: { fillColor: [230, 238, 231], textColor: [29, 70, 38], font: "NotoSans", fontStyle: "bold" },
      alternateRowStyles: { fillColor: [250, 251, 248] },
      didParseCell: (data) => {
        if (data.section !== "body" || !conclusionRows.has(data.row.index)) return;
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = [237, 244, 237];
        data.cell.styles.lineColor = [29, 70, 38];
        data.cell.styles.lineWidth = 0.3;
      },
      willDrawPage: () => drawHeader(),
      horizontalPageBreak: section.columns.length > 9,
      horizontalPageBreakRepeat: section.repeatColumns
        ?.map((column) => section.columns.indexOf(column))
        .filter((index) => index >= 0),
      margin: { top: 34, right: margin, bottom: PDF_FOOTER_RESERVE_MM, left: margin },
      didDrawPage: () => {
        // Tables add pages themselves. The complete, linked footer is painted afterwards.
      },
    });
    cursorY = ((pdf as typeof pdf & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY) + 10;
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    addPdfDocumentFooter(pdf, {
      leftLabel: reportFarmName,
      page,
      pageCount: pages,
      margin,
      developerLogo,
      developerQr,
      trackingUrl,
      printedAt,
    });
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

function reportSlugFor(title: string): string {
  const value = title.toLowerCase();
  if (value.includes("khata")) return "khata-summary";
  if (value.includes("stock")) return "stock-report";
  if (value.includes("animal") && value.includes("milk")) return "animal-milk-report";
  if (value.includes("animal")) return "animal-report";
  if (value.includes("milk") || value.includes("doodh")) return "milk-report";
  if (value.includes("maali") || value.includes("financial")) return "financial-report";
  if (value.includes("accounts")) return "accounts-report";
  if (value.includes("kharcha")) return "kharcha-report";
  if (value.includes("final") || value.includes("mukammal")) return "final-farm-report";
  return "farm-report";
}

function localPdfTitle(title: string): string {
  return title.replace(/^Milk Report/i, "Doodh ki Report").replace(/^Final Farm Report/i, "Farm ki Mukammal Report").replace(/^Financial Report/i, "Maali Report").replace(/^Animal Report/i, "Janwaron ki Report").replace(/^Animal Milk Report/i, "Janwar-wise Doodh").replace(/^Stock ki Report/i, "Stock Report");
}

function pdfPeriod(title: string): string {
  const period = title.split("—")[1]?.trim();
  return period ? period.replace(/\bto\b/g, "se").replace(/\buntil\b/g, "tak") : "Farm ka report";
}

export async function exportRows(filename: string, title: string, columns: string[], rows: Record<string, unknown>[], format: ExportFormat): Promise<void> {
  if (format === "csv") {
    downloadFile(`${filename}.csv`, toCsv(columns, rows, title), "text/csv;charset=utf-8");
  } else if (format === "xlsx") {
    downloadBlob(`${filename}.xlsx`, new Blob([await buildXlsx(title, columns, rows)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  } else {
    const farm = await getSettings();
    downloadBlob(`${filename}.pdf`, new Blob([await buildPdf(title, columns, rows, farm.farm_name)], { type: "application/pdf" }));
  }
}

export async function previewPdfRows(title: string, columns: string[], rows: Record<string, unknown>[]): Promise<void> {
  const farm = await getSettings();
  const blob = new Blob([await buildPdf(title, columns, rows, farm.farm_name)], { type: "application/pdf" });
  downloadBlob(`${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "dairy-report"}.pdf`, blob);
}
