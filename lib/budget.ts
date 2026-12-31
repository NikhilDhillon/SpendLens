import { ownAmount } from "./splits.ts";
import { merchantKey } from "./transfers.ts";
import type { Transaction } from "./types";

/** Something paid every month, such as rent or a phone bill. */
export type FixedExpense = {
  name: string;
  amount: number;
  /** The merchant it was found under, which keeps working after a rename. */
  match?: string;
  /** Months, such as "2026-12", that someone marked as paid themselves. */
  paidMonths?: string[];
};

export type Budget = { amount: number; fixedExpenses: FixedExpense[] };

export type BudgetStatus = {
  /** Fixed expenses: what was paid, plus what is still to come. */
  fixed: number;
  /** All other spending. */
  other: number;
  /** Negative when over budget. */
  left: number;
  expenses: Array<
    FixedExpense & {
      /** Without a date when it was marked as paid by hand. */
      paid?: { date?: string; amount: number };
    }
  >;
};

type Spending = Pick<
  Transaction,
  | "date"
  | "merchant"
  | "description"
  | "category"
  | "amount"
  | "status"
  | "excluded"
  | "transfer"
  | "split"
>;

export const MAX_FIXED_EXPENSES = 40;
/** Ten years. The oldest marks are dropped first. */
export const MAX_PAID_MONTHS = 120;

/** Bills in these categories can change from month to month, such as hydro. */
const BILLS = new Set(["Housing", "Utilities", "Subscriptions"]);
/** Regular, but never a fixed amount someone has to pay. */
const EVERYDAY = new Set(["Groceries", "Dining"]);
const DAY = 86_400_000;

/** Marks one fixed expense as paid in a month, or takes the mark away. */
export function togglePaid(budget: Budget, index: number, month: string): Budget {
  return {
    ...budget,
    fixedExpenses: budget.fixedExpenses.map((expense, position) => {
      if (position !== index) return expense;
      const months = expense.paidMonths ?? [];
      return {
        ...expense,
        paidMonths: months.includes(month)
          ? months.filter((item) => item !== month)
          : [...months, month].sort().slice(-MAX_PAID_MONTHS),
      };
    }),
  };
}

/**
 * Compares a month's spending with a budget. A fixed expense is set aside until
 * its payment shows up, and then that payment takes its place, so nothing is
 * counted twice. Once the month is over, only what was really paid counts.
 * Expenses marked as paid count at their usual amount until a payment is found.
 */
export function budgetStatus(
  budget: Budget,
  monthTransactions: Spending[],
  monthIsOver: boolean,
  month: string,
): BudgetStatus {
  const spending = monthTransactions.filter(isSpending);
  const pairs = budget.fixedExpenses
    .flatMap((expense, index) =>
      spending
        .filter((item) => paysFor(item, expense))
        .map((item) => ({
          index,
          item,
          difference: Math.min(
            ...costs(item).map((cost) => Math.abs(cost - expense.amount)),
          ),
        })),
    )
    // The closest amounts are paired up first. When several are equally close,
    // a bill is likelier than a purchase that happened to cost the same.
    .sort(
      (a, b) =>
        a.difference - b.difference ||
        Number(BILLS.has(b.item.category)) - Number(BILLS.has(a.item.category)),
    );
  const paid = new Map<number, Spending>();
  const used = new Set<Spending>();
  for (const { index, item } of pairs) {
    if (paid.has(index) || used.has(item)) continue;
    paid.set(index, item);
    used.add(item);
  }

  const expenses = budget.fixedExpenses.map((expense, index) => {
    const item = paid.get(index);
    if (item) {
      return { ...expense, paid: { date: item.date, amount: -ownAmount(item) } };
    }
    return expense.paidMonths?.includes(month)
      ? { ...expense, paid: { amount: expense.amount } }
      : expense;
  });
  const fixed = expenses.reduce(
    (total, expense: BudgetStatus["expenses"][number]) =>
      total + (expense.paid?.amount ?? (monthIsOver ? 0 : expense.amount)),
    0,
  );
  const other = spending
    .filter((item) => !used.has(item))
    .reduce((total, item) => total - ownAmount(item), 0);
  return {
    fixed: cents(fixed),
    other: cents(other),
    left: cents(budget.amount - fixed - other),
    expenses,
  };
}

/** Finds payments that come up about once a month, biggest first. */
export function findFixedExpenses(
  transactions: Spending[],
  today: string,
): FixedExpense[] {
  const payments = transactions.filter(
    (item) => isSpending(item) && !EVERYDAY.has(item.category),
  );
  const found = [...groupBy(payments, merchantKey)]
    .flatMap(([match, items]) => {
      const whole = monthlyPayment(items, today);
      // One merchant can take several payments a month, such as two
      // subscriptions, or rent among other e-transfers.
      const latest = whole
        ? [whole]
        : [...groupBy(items, ({ amount }) => amount.toFixed(2)).values()]
            .map((same) => monthlyPayment(same, today))
            .filter((item) => item !== undefined);
      return latest.map((item) => ({
        // Banks word every transfer alike, so its category says more.
        name: (item.transfer ? item.category : item.merchant).slice(0, 60),
        amount: -ownAmount(item),
        match,
      }));
    });
  return found
    .sort((a, b) => b.amount - a.amount)
    .slice(0, MAX_FIXED_EXPENSES);
}

/** Those not in the list yet. */
export function newFixedExpenses(
  found: FixedExpense[],
  current: FixedExpense[],
) {
  return found.filter(
    ({ match, amount }) =>
      !current.some(
        (expense) =>
          expense.match === match && isClose(expense.amount, amount, 0.25),
      ),
  );
}

/** The latest of some payments, if the last three were about a month apart. */
function monthlyPayment(items: Spending[], today: string) {
  const recent = [...items]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-3);
  if (recent.length < 3) return undefined;
  const [first, second, last] = recent;
  const monthly = [
    daysBetween(first.date, second.date),
    daysBetween(second.date, last.date),
  ].every((days) => days >= 24 && days <= 38);
  const stillGoing = daysBetween(last.date, today) <= 45;
  const change = BILLS.has(last.category) ? 0.5 : 0.1;
  const steady = [first, second].every((item) =>
    isClose(-item.amount, -last.amount, change),
  );
  return monthly && stillGoing && steady ? last : undefined;
}

function paysFor(item: Spending, expense: FixedExpense) {
  // Unrelated transfers look the same, so their amounts must nearly agree.
  const close = costs(item).some((cost) =>
    isClose(cost, expense.amount, item.transfer ? 0.1 : 0.5),
  );
  if (expense.match) return close && merchantKey(item) === expense.match;
  const name = expense.name.trim().toLowerCase();
  const named =
    name.length >= 3 &&
    `${item.merchant} ${item.description}`.toLowerCase().includes(name);
  // A grocery trip can easily cost the same as a bill.
  const sameAmount =
    costs(item).some((cost) => cents(cost) === cents(expense.amount)) &&
    !EVERYDAY.has(item.category);
  return (named && close) || sameAmount;
}

function isSpending({ amount, status, excluded }: Spending) {
  return amount < 0 && status === "posted" && !excluded;
}

/** A shared bill may be in the budget as the whole bill, or as one's part. */
function costs(item: Spending) {
  return [-item.amount, -ownAmount(item)];
}

function isClose(a: number, b: number, share: number) {
  return Math.abs(a - b) <= Math.max(a, b) * share;
}

function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}

function cents(amount: number) {
  return Math.round(amount * 100) / 100;
}
