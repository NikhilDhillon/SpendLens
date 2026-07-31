import { categoryColors } from "./demo-data";
import type {
  Account,
  CategoryTotal,
  MonthlySummary,
  Transaction,
} from "./types";

export function formatCurrency(
  amount: number,
  options: { compact?: boolean; showSign?: boolean } = {},
) {
  const formatter = new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    maximumFractionDigits: options.compact ? 0 : 2,
    signDisplay: options.showSign ? "exceptZero" : "auto",
    notation: options.compact ? "compact" : "standard",
  });

  return formatter.format(amount);
}

export function monthKey(date: string) {
  return date.slice(0, 7);
}

export function monthLabel(value: string) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}-01T12:00:00Z`));
}

export function transactionsForMonth(
  transactions: Transaction[],
  month: string,
) {
  return transactions.filter((transaction) => monthKey(transaction.date) === month);
}

export function normalizeSpendingCategory(category: string) {
  if (category === "Income" || category === "Transfer") {
    return null;
  }

  return Object.prototype.hasOwnProperty.call(categoryColors, category)
    ? category
    : "Misc";
}

export function calculateMonthlySummary(
  transactions: Transaction[],
  month: string,
): MonthlySummary {
  const current = transactionsForMonth(transactions, month).filter(
    (transaction) => transaction.status === "posted" && !transaction.excluded,
  );
  const previousMonth = previousMonthKey(month);
  const previous = transactionsForMonth(transactions, previousMonth).filter(
    (transaction) => transaction.status === "posted" && !transaction.excluded,
  );

  const income = sum(current.filter((transaction) => transaction.amount > 0));
  const spending = Math.abs(
    sum(current.filter((transaction) => transaction.amount < 0)),
  );
  const previousSpending = Math.abs(
    sum(previous.filter((transaction) => transaction.amount < 0)),
  );
  const changePercent =
    previousSpending > 0
      ? ((spending - previousSpending) / previousSpending) * 100
      : 0;

  return {
    income,
    spending,
    net: income - spending,
    previousSpending,
    changePercent,
  };
}

export function categoryBreakdown(
  transactions: Transaction[],
  month: string,
): CategoryTotal[] {
  const totals = new Map<string, number>();

  transactionsForMonth(transactions, month)
    .filter(
      (transaction) =>
        transaction.amount < 0 &&
        transaction.status === "posted" &&
        !transaction.excluded &&
        normalizeSpendingCategory(transaction.category) !== null,
    )
    .forEach((transaction) => {
      const category =
        normalizeSpendingCategory(transaction.category) ?? "Misc";
      totals.set(
        category,
        (totals.get(category) ?? 0) + Math.abs(transaction.amount),
      );
    });

  return [...totals.entries()]
    .map(([category, amount]) => ({
      category,
      amount,
      color: categoryColors[category] ?? "#8a928d",
    }))
    .sort((a, b) => b.amount - a.amount);
}

export function spendingTimeline(
  transactions: Transaction[],
  month: string,
) {
  const daily = new Map<number, number>();

  transactionsForMonth(transactions, month)
    .filter(
      (transaction) =>
        transaction.amount < 0 &&
        transaction.status === "posted" &&
        !transaction.excluded,
    )
    .forEach((transaction) => {
      const day = Number(transaction.date.slice(8, 10));
      daily.set(day, (daily.get(day) ?? 0) + Math.abs(transaction.amount));
    });

  let running = 0;
  return Array.from({ length: 31 }, (_, index) => {
    const day = index + 1;
    running += daily.get(day) ?? 0;
    return { day: `${day}`, spending: Number(running.toFixed(2)) };
  });
}

export function totalNetWorth(accounts: Account[]) {
  return accounts.reduce((total, account) => total + account.balance, 0);
}

export function answerFinancialQuestion(
  question: string,
  transactions: Transaction[],
  month: string,
) {
  const normalized = question.toLowerCase();
  const categories = categoryBreakdown(transactions, month);
  const summary = calculateMonthlySummary(transactions, month);
  const monthName = monthLabel(month);

  if (normalized.includes("subscription")) {
    const subscriptions = transactionsForMonth(transactions, month).filter(
      (transaction) =>
        transaction.category === "Subscriptions" && transaction.amount < 0,
    );
    const total = Math.abs(sum(subscriptions));
    return `You have ${subscriptions.length} subscription charges in ${monthName}: ${subscriptions
      .map((transaction) => `${transaction.merchant} (${formatCurrency(Math.abs(transaction.amount))})`)
      .join(" and ")}. Together they total ${formatCurrency(total)}.`;
  }

  if (normalized.includes("dining") || normalized.includes("restaurant")) {
    const dining = categories.find((item) => item.category === "Dining");
    const previousDining = categoryBreakdown(
      transactions,
      previousMonthKey(month),
    ).find((item) => item.category === "Dining");
    const change =
      previousDining && dining
        ? ((dining.amount - previousDining.amount) / previousDining.amount) * 100
        : 0;
    return `Dining spending is ${formatCurrency(dining?.amount ?? 0)} in ${monthName}, ${Math.abs(change).toFixed(0)}% ${change >= 0 ? "higher" : "lower"} than last month.`;
  }

  if (
    normalized.includes("most") ||
    normalized.includes("largest") ||
    normalized.includes("top")
  ) {
    const top = categories[0];
    return top
      ? `Your largest spending category in ${monthName} is ${top.category} at ${formatCurrency(top.amount)}. That is ${((top.amount / summary.spending) * 100).toFixed(0)}% of your settled spending.`
      : `There is not enough settled spending data for ${monthName}.`;
  }

  return `In ${monthName}, you received ${formatCurrency(summary.income)}, spent ${formatCurrency(summary.spending)}, and kept ${formatCurrency(summary.net)}. Housing and groceries are the clearest opportunities to review.`;
}

function previousMonthKey(month: string) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7);
}

function sum(transactions: Transaction[]) {
  return transactions.reduce((total, transaction) => total + transaction.amount, 0);
}
