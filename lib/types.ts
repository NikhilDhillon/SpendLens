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
  /** Missing when someone else paid. */
  accountId?: string;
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
  /** For an expense shared with others. */
  split?: TransactionSplit;
  /** Who paid, when it wasn't the user. The amount is only the user's part. */
  paidBy?: string;
  logoText: string;
  logoColor: string;
};

export type TransactionSplit = {
  /** The user's own part, as a positive amount. */
  share: number;
  /** Everyone sharing it equally, or undefined for a custom share. */
  people?: number;
  /** Also covers the merchant's other payments. */
  always: boolean;
  /** The id of the transaction whose split covers this one too. */
  from?: string;
};

export type CategoryTotal = {
  category: string;
  amount: number;
  color: string;
};

export type MonthlySummary = {
  income: number;
  /** Only the user's part of shared expenses. */
  spending: number;
  /** What the user paid for other people. */
  covered: number;
  net: number;
  previousSpending: number;
  changePercent: number;
};
