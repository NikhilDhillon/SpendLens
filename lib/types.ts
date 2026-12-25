import type { CardDates } from "./statements";

export type AccountType = "chequing" | "savings" | "credit" | "loan";

export type Account = {
  id: string;
  institution: string;
  institutionShort: string;
  name: string;
  mask: string;
  type: AccountType;
  balance: number;
  available?: number;
  currency: "CAD" | "USD";
  color: string;
  lastSynced: string;
  /** The bank wants the user to sign in again before it will share updates. */
  needsReconnect?: boolean;
  /** For cards, once someone has added them. */
  cardDates?: CardDates;
};

export type TransactionStatus = "posted" | "pending";

export type Transaction = {
  id: string;
  accountId: string;
  date: string;
  merchant: string;
  description: string;
  category: string;
  amount: number;
  status: TransactionStatus;
  excluded?: boolean;
  /** A transfer, which only counts once someone says it should. */
  transfer?: boolean;
  /** The id of the transfer whose choice made this one count too. */
  countedFrom?: string;
  logoText: string;
  logoColor: string;
};

export type CategoryTotal = {
  category: string;
  amount: number;
  color: string;
};

export type MonthlySummary = {
  income: number;
  spending: number;
  net: number;
  previousSpending: number;
  changePercent: number;
};
