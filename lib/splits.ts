import type { Row } from "@/db/types";
import { isMonthlyRepeat, merchantKey } from "./transfers.ts";
import type { Transaction, TransactionSplit } from "./types";

/** An equal split between some people, or the user's own part of it. */
export type SplitChoice =
  | { people: number; always: boolean }
  | { share: number };

export const MAX_PEOPLE = 20;

type SplitRow = Pick<
  Row<"transaction_splits">,
  "transaction_id" | "people" | "my_share" | "always"
>;

type TransactionRow = Pick<
  Row<"transactions">,
  | "id"
  | "account_id"
  | "date"
  | "merchant"
  | "description"
  | "category"
  | "amount"
  | "excluded"
> & { transfer: boolean };

/**
 * Works out the user's part of each shared expense. A split marked as "always"
 * also covers the merchant's other payments: later ones, until another such
 * split replaces it, and earlier ones that no other split covers. A split saved
 * on a payment itself always comes first.
 */
export function applySplits<T extends TransactionRow>(
  rows: T[],
  splits: SplitRow[],
): Array<T & { split: TransactionSplit | null }> {
  const splitFor = new Map(splits.map((item) => [item.transaction_id, item]));
  const rules = rows
    .flatMap((row) => {
      const people = splitFor.get(row.id)?.people;
      return people && splitFor.get(row.id)?.always ? [{ row, people }] : [];
    })
    .sort((a, b) => a.row.date.localeCompare(b.row.date));

  return rows.map((row) => {
    // Money coming in, or moving between accounts, isn't an expense to share.
    if (row.amount >= 0 || row.excluded) return { ...row, split: null };
    const own = splitFor.get(row.id);
    if (own) {
      return {
        ...row,
        split: toSplit(
          row.amount,
          own.people === null
            ? { share: own.my_share ?? 0 }
            : { people: own.people, always: own.always },
        ),
      };
    }
    const matching = rules.filter((rule) => isCovered(row, rule.row));
    const rule =
      matching.findLast((item) => item.row.date <= row.date) ?? matching[0];
    if (!rule) return { ...row, split: null };
    return {
      ...row,
      split: {
        ...toSplit(row.amount, { people: rule.people, always: false }),
        from: rule.row.id,
      },
    };
  });
}

/** What a choice means for an expense of this amount. */
export function toSplit(amount: number, choice: SplitChoice): TransactionSplit {
  const total = Math.abs(amount);
  return "people" in choice
    ? {
        share: cents(total / choice.people),
        people: choice.people,
        always: choice.always,
      }
    : // The amount can still change while a purchase is pending.
      { share: Math.min(choice.share, total), always: false };
}

/** The amount that is really the user's: their part of a shared expense. */
export function ownAmount({
  amount,
  split,
}: Pick<Transaction, "amount" | "split">) {
  return split ? -split.share : amount;
}

/** What the user paid for other people. */
export function coveredAmount(
  transaction: Pick<Transaction, "amount" | "split">,
) {
  return cents(ownAmount(transaction) - transaction.amount);
}

/** Every e-transfer has the same merchant, so those must match more closely. */
function isCovered(row: TransactionRow, rule: TransactionRow) {
  return row.transfer || rule.transfer
    ? isMonthlyRepeat(rule, row)
    : merchantKey(row) === merchantKey(rule);
}

function cents(amount: number) {
  return Math.round(amount * 100) / 100;
}
