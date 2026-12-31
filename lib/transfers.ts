import type { Row } from "@/db/types";

/** Each month's payment can land a few days either side of the usual date. */
const DAYS_EITHER_SIDE = 5;
const DAY = 86_400_000;

type TransactionRow = Pick<
  Row<"transactions">,
  "id" | "account_id" | "date" | "description" | "category" | "amount" | "excluded"
>;

export type CategoryChoice = Pick<
  Row<"category_overrides">,
  "transaction_id" | "original_category" | "selected_category" | "updated_at"
>;

export type TransferDetails = {
  /** Money the bank or the user calls a transfer, whether or not it counts. */
  transfer: boolean;
  /** The transaction whose choice made this one count, if it was automatic. */
  counted_from: string | null;
};

/**
 * Transfers are left out of totals until someone gives one a real category.
 * That choice also covers the same transfer in other months, such as rent.
 * It is worked out on every read, so undoing the choice undoes the rest, and a
 * choice made for one transaction is never replaced by another one's.
 */
export function applyTransferChoices<T extends TransactionRow>(
  rows: T[],
  choices: CategoryChoice[],
): Array<T & TransferDetails> {
  const choiceFor = new Map(choices.map((item) => [item.transaction_id, item]));
  const repeats = rows
    .flatMap((row) => {
      const choice = choiceFor.get(row.id);
      return choice?.original_category === "Transfer" &&
        choice.selected_category !== "Transfer"
        ? [{ row, choice }]
        : [];
    })
    .sort((a, b) => b.choice.updated_at.localeCompare(a.choice.updated_at));

  return rows.map((row) => {
    const choice = choiceFor.get(row.id);
    if (choice) {
      return {
        ...row,
        category: choice.selected_category,
        excluded: choice.selected_category === "Transfer",
        transfer:
          choice.original_category === "Transfer" ||
          choice.selected_category === "Transfer",
        counted_from: null,
      };
    }
    const transfer = row.excluded || row.category === "Transfer";
    const match = transfer
      ? repeats.find((repeat) => isMonthlyRepeat(repeat.row, row))
      : undefined;
    if (!match) return { ...row, transfer, counted_from: null };
    return {
      ...row,
      category: match.choice.selected_category,
      excluded: false,
      transfer,
      counted_from: match.row.id,
    };
  });
}

/** Banks word every e-transfer alike, so the amount and timing must agree too. */
export function isMonthlyRepeat(a: TransactionRow, b: TransactionRow) {
  return (
    a.account_id === b.account_id &&
    Math.round(a.amount * 100) === Math.round(b.amount * 100) &&
    wording(a.description) === wording(b.description) &&
    isMonthsApart(a.date, b.date)
  );
}

/** Reference numbers change every time, so words with digits are ignored. */
export function wording(description: string) {
  return description
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word && !/\d/.test(word))
    .join(" ");
}

/** Groups payments to one merchant, whatever the reference number. */
export function merchantKey({ merchant }: { merchant: string }) {
  return wording(merchant) || merchant.toLowerCase();
}

function isMonthsApart(a: string, b: string) {
  const [year, month, day] = a.split("-").map(Number);
  const [otherYear, otherMonth] = b.split("-").map(Number);
  const target = Date.parse(`${b}T00:00:00Z`);
  const months = (otherYear - year) * 12 + (otherMonth - month);
  return [months - 1, months, months + 1].some((offset) => {
    if (offset === 0) return false;
    // The 31st falls on the last day of a shorter month.
    const lastDay = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
    const expected = Date.UTC(year, month - 1 + offset, Math.min(day, lastDay));
    return Math.abs(target - expected) <= DAYS_EITHER_SIDE * DAY;
  });
}
