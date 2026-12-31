import { categoryColors } from "./demo-data";
import { inMonthOfYear, monthOf, monthRange, previousMonth } from "./months";
import { coveredAmount, ownAmount } from "./splits";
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

export function transactionsForMonth(
  transactions: Transaction[],
  month: string,
  startDay: number,
) {
  return transactions.filter((transaction) => monthOf(transaction.date, startDay) === month);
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
  startDay: number,
): MonthlySummary {
  const current = transactionsForMonth(transactions, month, startDay).filter(
    (transaction) => transaction.status === "posted" && !transaction.excluded,
  );
  const previous = transactionsForMonth(
    transactions,
    previousMonth(month),
    startDay,
  ).filter(
    (transaction) => transaction.status === "posted" && !transaction.excluded,
  );

  const income = sum(current.filter((transaction) => transaction.amount > 0));
  const spending = Math.abs(
    sum(current.filter((transaction) => transaction.amount < 0)),
  );
  const previousSpending = Math.abs(
    sum(previous.filter((transaction) => transaction.amount < 0)),
  );
  const covered = current.reduce(
    (total, transaction) => total + coveredAmount(transaction),
    0,
  );
  const changePercent =
    previousSpending > 0
      ? ((spending - previousSpending) / previousSpending) * 100
      : 0;

  return {
    income,
    spending,
    covered,
    net: income - spending,
    previousSpending,
    changePercent,
  };
}

export function categoryBreakdown(
  transactions: Transaction[],
  month: string,
  startDay: number,
): CategoryTotal[] {
  const totals = new Map<string, number>();

  transactionsForMonth(transactions, month, startDay)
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
        (totals.get(category) ?? 0) + Math.abs(ownAmount(transaction)),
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
  startDay: number,
) {
  const daily = new Map<string, number>();

  transactionsForMonth(transactions, month, startDay)
    .filter(
      (transaction) =>
        transaction.amount < 0 &&
        transaction.status === "posted" &&
        !transaction.excluded,
    )
    .forEach((transaction) => {
      daily.set(
        transaction.date,
        (daily.get(transaction.date) ?? 0) + Math.abs(ownAmount(transaction)),
      );
    });

  let running = 0;
  const { start, end } = monthRange(month, startDay);
  const timeline: Array<{ day: string; spending: number }> = [];
  const day = new Date(`${start}T12:00:00Z`);
  for (let date = start; date <= end; date = day.toISOString().slice(0, 10)) {
    running += daily.get(date) ?? 0;
    timeline.push({
      day: `${day.getUTCDate()}`,
      spending: Number(running.toFixed(2)),
    });
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return timeline;
}

export function totalNetWorth(accounts: Account[]) {
  return accounts.reduce((total, account) => total + account.balance, 0);
}

export function answerFinancialQuestion(
  question: string,
  transactions: Transaction[],
  month: string,
  startDay: number,
) {
  const normalized = question.toLowerCase();
  const categories = categoryBreakdown(transactions, month, startDay);
  const summary = calculateMonthlySummary(transactions, month, startDay);
  const when = inMonthOfYear(month, startDay);

  if (normalized.includes("subscription")) {
    const subscriptions = transactionsForMonth(transactions, month, startDay).filter(
      (transaction) =>
        transaction.category === "Subscriptions" && transaction.amount < 0,
    );
    const total = Math.abs(sum(subscriptions));
    return `You have ${subscriptions.length} subscription charges ${when}: ${subscriptions
      .map((transaction) => `${transaction.merchant} (${formatCurrency(Math.abs(ownAmount(transaction)))})`)
      .join(" and ")}. Together they total ${formatCurrency(total)}.`;
  }

  if (normalized.includes("dining") || normalized.includes("restaurant")) {
    const dining = categories.find((item) => item.category === "Dining");
    const previousDining = categoryBreakdown(
      transactions,
      previousMonth(month),
      startDay,
    ).find((item) => item.category === "Dining");
    const change =
      previousDining && dining
        ? ((dining.amount - previousDining.amount) / previousDining.amount) * 100
        : 0;
    return `Dining spending is ${formatCurrency(dining?.amount ?? 0)} ${when}, ${Math.abs(change).toFixed(0)}% ${change >= 0 ? "higher" : "lower"} than last month.`;
  }

  if (
    normalized.includes("most") ||
    normalized.includes("largest") ||
    normalized.includes("top")
  ) {
    const top = categories[0];
    return top
      ? `Your largest spending category ${when} is ${top.category} at ${formatCurrency(top.amount)}. That is ${((top.amount / summary.spending) * 100).toFixed(0)}% of your settled spending.`
      : `There is not enough settled spending data ${when}.`;
  }

  return `You received ${formatCurrency(summary.income)}, spent ${formatCurrency(summary.spending)}, and kept ${formatCurrency(summary.net)} ${when}.`;
}

function sum(transactions: Transaction[]) {
  return transactions.reduce((total, transaction) => total + ownAmount(transaction), 0);
}
