import type { Transaction } from "./types";

/** An expense someone else paid for the user. */
export type PaidForMe = {
  id: string;
  date: string;
  merchant: string;
  category: string;
  /** The user's own part, as a positive amount. */
  amount: number;
  paidBy: string;
};

/**
 * Counts like any other purchase, but belongs to no account, so balances and
 * card statements are left alone.
 */
export function toTransaction(expense: PaidForMe): Transaction {
  return {
    id: expense.id,
    date: expense.date,
    merchant: expense.merchant,
    description: "",
    category: expense.category,
    amount: -expense.amount,
    status: "posted",
    paidBy: expense.paidBy,
    logoText: expense.merchant.slice(0, 2).toUpperCase(),
    logoColor: "#8a94a6",
  };
}

/** Everyone who has paid before, most recent first. */
export function pastPayers(
  transactions: Array<Pick<Transaction, "date" | "paidBy">>,
) {
  return [
    ...new Set(
      transactions
        .filter(({ paidBy }) => paidBy)
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(({ paidBy }) => paidBy!),
    ),
  ];
}
