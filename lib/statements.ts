import type { Transaction } from "./types";

/** The days of the month a card's statement closes and its payment is due. */
export type CardDates = { closes: number; due: number };

export type Statement = {
  closedOn: string;
  dueOn: string;
  /** Negative once the due date has passed. */
  daysLeft: number;
  nextCloseOn: string;
  /** What was owed when the statement closed. */
  balance: number;
  /** What is left of it after payments made since then. */
  left: number;
};

type CardTransaction = Pick<
  Transaction,
  "accountId" | "date" | "amount" | "status" | "description" | "transfer"
>;

/**
 * Canadian cards give at least 21 days to pay. This is a little less, because
 * a fixed day of the month comes round sooner after a short month.
 */
const SHORTEST_WAIT = 15;
const DAY = 86_400_000;

/**
 * A card's latest statement. Banks only share what is owed today, so this takes
 * away everything that has happened since the statement closed.
 */
export function latestStatement(
  card: { id: string; balance: number },
  transactions: CardTransaction[],
  dates: CardDates,
  today: string,
): Statement {
  const thisMonth = dayInMonth(today, 0, dates.closes);
  // On the closing day itself, the statement isn't finished yet.
  const closed = thisMonth < today ? 0 : -1;
  const closedOn = dayInMonth(today, closed, dates.closes);
  const dueOn = [0, 1, 2]
    .map((offset) => dayInMonth(closedOn, offset, dates.due))
    .find((date) => daysBetween(closedOn, date) >= SHORTEST_WAIT)!;

  const posted = transactions.filter(
    (item) => item.accountId === card.id && item.status === "posted",
  );
  const balance = owedOn(card.balance, posted, closedOn);
  const paid = sum(
    posted.filter((item) => item.date > closedOn && isPayment(item)),
  );
  return {
    closedOn,
    dueOn,
    daysLeft: daysBetween(today, dueOn),
    nextCloseOn: dayInMonth(today, closed + 1, dates.closes),
    balance: Math.max(0, balance),
    left: Math.max(0, cents(balance - paid)),
  };
}

/**
 * Works out a card's closing day from bills that were paid in full: the payment
 * equals what was owed that day. Undefined unless one day clearly stands out.
 */
export function suggestClosingDay(
  card: { id: string; balance: number },
  transactions: CardTransaction[],
  today: string,
): number | undefined {
  const posted = transactions.filter(
    (item) => item.accountId === card.id && item.status === "posted",
  );
  const payments = posted.filter(isPayment);
  const first = posted.map(({ date }) => date).sort()[0];
  if (!first || payments.length < 3) return undefined;

  const scores = Array.from({ length: 31 }, (_, index) => {
    const day = index + 1;
    let matches = 0;
    for (let offset = 0; offset > -24; offset -= 1) {
      const closedOn = dayInMonth(today, offset, day);
      if (closedOn < first) break;
      const nextCloseOn = dayInMonth(today, offset + 1, day);
      const owed = owedOn(card.balance, posted, closedOn);
      const paidInFull = payments.some(
        ({ date, amount }) =>
          date > closedOn && date <= nextCloseOn && cents(amount) === owed,
      );
      if (owed > 0 && paidInFull) matches += 1;
    }
    return { day, matches };
  }).sort((a, b) => b.matches - a.matches);

  const [best, second] = scores;
  return best.matches >= 3 && best.matches >= second.matches * 1.5
    ? best.day
    : undefined;
}

/** Saved dates, or undefined when they can't be used. */
export function toCardDates(value: unknown): CardDates | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { closes, due } = value as Record<string, unknown>;
  return isDay(closes) && isDay(due) ? { closes, due } : undefined;
}

function isDay(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 31
  );
}

/** Refunds lower a balance, but banks don't count them as a payment. */
function isPayment({ amount, transfer, description }: CardTransaction) {
  return (
    amount > 0 && (transfer === true || /payment|paiement/i.test(description))
  );
}

/** What a card owed at the end of a day. Card balances are negative. */
function owedOn(balance: number, posted: CardTransaction[], date: string) {
  return cents(sum(posted.filter((item) => item.date > date)) - balance);
}

/** A day some months away. The 31st becomes the last day of a shorter month. */
function dayInMonth(from: string, offset: number, day: number) {
  const [year, month] = from.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
  return new Date(
    Date.UTC(year, month - 1 + offset, Math.min(day, lastDay)),
  )
    .toISOString()
    .slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}

function sum(items: CardTransaction[]) {
  return items.reduce((total, { amount }) => total + amount, 0);
}

function cents(amount: number) {
  return Math.round(amount * 100) / 100;
}
