import { getAccountEntries } from "./galla";
import { amount, type Account, type Animal, type Customer, type Expense, type ExpenseCategory, type MilkDelivery, type OtherIncome, type Payment } from "./farm-data";

export type DashboardTransaction = {
  id: string;
  date: string;
  title: string;
  party: string;
  amount: number;
  direction: "in" | "out" | "transfer";
};

/** Read the existing account ledger once per account, then show a single row per movement. */
export async function loadDashboardTransactions(input: {
  date: string;
  accounts: Account[];
  animals: Pick<Animal, "id" | "tag" | "name">[];
  customers: Customer[];
  payments: Payment[];
  deliveries: MilkDelivery[];
  expenses: Expense[];
  categories: ExpenseCategory[];
  otherIncome: OtherIncome[];
}): Promise<DashboardTransaction[]> {
  const month = input.date.slice(0, 7);
  const start = `${month}-01`;
  const ledgerRows = (await Promise.all(input.accounts
    .filter((account) => account.opening_date <= input.date)
    .map((account) => getAccountEntries(account.id, month)))).flat();
  const customers = new Map(input.customers.map((customer) => [customer.id, customer]));
  const payments = new Map(input.payments.map((payment) => [payment.id, payment]));
  const deliveries = new Map(input.deliveries.map((delivery) => [delivery.id, delivery]));
  const expenses = new Map(input.expenses.map((expense) => [expense.id, expense]));
  const categories = new Map(input.categories.map((category) => [category.id, category]));
  const otherIncome = new Map(input.otherIncome.map((income) => [income.id, income]));
  const animals = new Map(input.animals.map((animal) => [animal.id, animal]));
  const transactions = ledgerRows.filter((row) => row.entry_date >= start && row.entry_date <= input.date)
    // A transfer has two account-ledger legs; show its receiving leg once.
    .filter((row) => row.entry_kind !== "transfer_out")
    .map((row): DashboardTransaction => {
      if (row.entry_kind === "payment") {
        const payment = payments.get(row.ref_id);
        const customer = payment ? customers.get(payment.customer_id) : undefined;
        const delivery = payment?.delivery_id ? deliveries.get(payment.delivery_id) : undefined;
        const isCashSale = Boolean(delivery && customers.get(delivery.customer_id)?.kind === "cash");
        return { id: `${row.entry_kind}-${row.ref_id}`, date: row.entry_date,
          title: isCashSale ? "Naqd doodh sale" : "Wusooli", party: customer?.name ?? "Customer",
          amount: amount(row.money_in), direction: "in" };
      }
      if (row.entry_kind === "milk_cash_sale") {
        return { id: `${row.entry_kind}-${row.ref_id}`, date: row.entry_date, title: "Naqd doodh sale",
          party: row.description.replace(/^Naqd doodh farokht\s*/, "") || "Naqd", amount: amount(row.money_in), direction: "in" };
      }
      if (row.entry_kind === "expense") {
        const expense = expenses.get(row.ref_id);
        const category = expense ? categories.get(expense.category_id) : undefined;
        return { id: `${row.entry_kind}-${row.ref_id}`, date: row.entry_date,
          title: category?.name ? `Kharcha · ${category.name}` : "Farm kharcha",
          party: expense?.received_by || "Farm", amount: amount(row.money_out), direction: "out" };
      }
      if (row.entry_kind === "other_income") {
        const income = otherIncome.get(row.ref_id);
        const animalTag = income?.animal_id ? animals.get(income.animal_id)?.tag : null;
        return { id: `${row.entry_kind}-${row.ref_id}`, date: row.entry_date,
          title: income?.kind === "animal_sale" ? "Janwar ki farokht" : "Doosri aamdani",
          party: animalTag ?? income?.note ?? "Farm", amount: amount(row.money_in), direction: "in" };
      }
      return { id: `${row.entry_kind}-${row.ref_id}`, date: row.entry_date,
        title: row.entry_kind === "transfer_in" ? "Account mein transfer" : "Account movement",
        party: row.description.replace(/^(Mila|Diya):\s*/, ""),
        amount: amount(row.money_in) || amount(row.money_out), direction: "transfer" };
    });
  return transactions.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 5);
}
