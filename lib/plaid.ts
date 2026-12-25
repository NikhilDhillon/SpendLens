import {
  Configuration,
  CountryCode,
  PlaidApi,
  PlaidEnvironments,
  Products,
  type AccountBase,
  type LinkTokenCreateRequest,
  type Transaction as PlaidTransaction,
} from "plaid";
import type { SyncedTransaction } from "@/db/types";
import { plaidEnvironment } from "@/lib/bank-mode";

export function hasPlaidKeys() {
  return Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
}

/**
 * Settings that must be in place before Plaid Link opens. Checking up front
 * matters: a connection that fails after sign-in still uses up a Plaid Item.
 */
export function missingPlaidSettings() {
  const missing: string[] = [];
  if (!process.env.PLAID_CLIENT_ID) missing.push("PLAID_CLIENT_ID");
  if (!process.env.PLAID_SECRET) missing.push("PLAID_SECRET");
  if ((process.env.TOKEN_ENCRYPTION_KEY ?? "").length < 24) {
    missing.push("TOKEN_ENCRYPTION_KEY (at least 24 characters)");
  }
  return missing;
}

const RECONNECT_CODES = new Set([
  "ITEM_LOGIN_REQUIRED",
  "INVALID_CREDENTIALS",
  "INVALID_MFA",
  "ITEM_LOCKED",
  "USER_SETUP_REQUIRED",
  "ACCESS_NOT_GRANTED",
]);

function plaidErrorData(error: unknown) {
  if (!error || typeof error !== "object" || !("response" in error)) return null;
  const response = error.response;
  if (!response || typeof response !== "object" || !("data" in response)) {
    return null;
  }
  const data = response.data;
  if (!data || typeof data !== "object") return null;
  return data as {
    error_code?: string;
    error_message?: string;
    display_message?: string | null;
  };
}

export function plaidErrorCode(error: unknown) {
  return plaidErrorData(error)?.error_code ?? null;
}

export function plaidErrorMessage(error: unknown, fallback: string) {
  const data = plaidErrorData(error);
  return (
    data?.display_message ||
    data?.error_message ||
    (error instanceof Error ? error.message : fallback)
  );
}

export function needsReconnect(error: unknown) {
  return RECONNECT_CODES.has(plaidErrorCode(error) ?? "");
}

export function getPlaidClient() {
  if (!process.env.PLAID_CLIENT_ID || !process.env.PLAID_SECRET) {
    throw new Error("Plaid credentials are not configured");
  }

  return new PlaidApi(
    new Configuration({
      basePath: PlaidEnvironments[plaidEnvironment()],
      baseOptions: {
        headers: {
          "PLAID-CLIENT-ID": process.env.PLAID_CLIENT_ID,
          "PLAID-SECRET": process.env.PLAID_SECRET,
          "Plaid-Version": "2020-09-14",
        },
      },
    }),
  );
}

/** Pass an access token to repair that connection instead of adding a new one. */
export async function createPlaidLinkToken(
  userId: string,
  accessToken?: string,
) {
  const client = getPlaidClient();
  const request: LinkTokenCreateRequest = {
    client_name: "SpendLens",
    language: "en",
    country_codes: [CountryCode.Ca],
    user: {
      client_user_id: await safePlaidUserId(userId),
    },
  };
  if (accessToken) {
    request.access_token = accessToken;
  } else {
    request.products = [Products.Transactions];
    request.transactions = { days_requested: 730 };
  }
  if (process.env.PLAID_WEBHOOK_URL) request.webhook = process.env.PLAID_WEBHOOK_URL;

  const response = await client.linkTokenCreate(request);
  return response.data.link_token;
}

export function mapPlaidAccount(
  account: AccountBase,
  context: {
    userId: string;
    itemId: string;
    institutionName: string;
    institutionShort: string;
    color: string;
    syncedAt: string;
  },
) {
  const type = mapAccountType(account.type, account.subtype);
  const currentBalance = account.balances.current ?? 0;

  return {
    id: `${context.userId}:${account.account_id}`,
    user_id: context.userId,
    plaid_item_id: context.itemId,
    plaid_account_id: account.account_id,
    institution_name: context.institutionName,
    institution_short: context.institutionShort,
    name: account.name,
    mask: account.mask ?? "••••",
    type,
    // Plaid reports what is owed as a positive number.
    balance:
      type === "credit" || type === "loan" ? -currentBalance : currentBalance,
    available: account.balances.available,
    currency:
      account.balances.iso_currency_code ??
      account.balances.unofficial_currency_code ??
      "CAD",
    color: context.color,
    active: true,
    last_synced_at: context.syncedAt,
    updated_at: context.syncedAt,
  };
}

export function mapPlaidTransaction(
  transaction: PlaidTransaction,
  userId: string,
  categoryOverride?: string,
): SyncedTransaction {
  const merchant = transaction.merchant_name ?? transaction.name;
  const category =
    categoryOverride ?? mapPlaidCategory(transaction, transaction.name);
  const visual = merchantVisual(merchant);

  return {
    id: `${userId}:${transaction.transaction_id}`,
    account_id: `${userId}:${transaction.account_id}`,
    plaid_transaction_id: transaction.transaction_id,
    pending_transaction_id: transaction.pending_transaction_id,
    date: transaction.date,
    authorized_date: transaction.authorized_date,
    merchant,
    description: transaction.original_description ?? transaction.name,
    category,
    amount: -transaction.amount,
    status: transaction.pending ? "pending" : "posted",
    excluded: shouldExcludeTransaction(category, transaction.name),
    logo_text: visual.text,
    logo_color: visual.color,
  };
}

export function institutionVisual(name: string) {
  const normalized = name.toLowerCase();
  if (normalized.includes("royal bank") || normalized.includes("rbc")) {
    return { short: "RBC", color: "#1d55a5" };
  }
  if (normalized.includes("scotia")) {
    return { short: "S", color: "#d94c45" };
  }
  if (normalized.includes("td")) {
    return { short: "TD", color: "#167a53" };
  }
  if (normalized.includes("eq")) {
    return { short: "EQ", color: "#8557a6" };
  }
  const words = name.split(/\s+/).filter(Boolean);
  return {
    short: words
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase(),
    color: "#346b55",
  };
}

function mapAccountType(type: string, subtype: string | null) {
  if (type === "credit") return "credit";
  if (type === "loan") return "loan";
  if (subtype === "savings") return "savings";
  return "chequing";
}

function mapPlaidCategory(transaction: PlaidTransaction, description: string) {
  const primary = transaction.personal_finance_category?.primary ?? "";
  const detailed = transaction.personal_finance_category?.detailed ?? "";

  if (primary === "INCOME") return "Income";
  if (primary.startsWith("TRANSFER")) return "Transfer";
  if (primary === "RENT_AND_UTILITIES") {
    return detailed.includes("RENT") ? "Housing" : "Utilities";
  }
  if (primary === "FOOD_AND_DRINK") {
    return detailed.includes("GROCER") ? "Groceries" : "Dining";
  }
  if (primary === "TRANSPORTATION") return "Transport";
  if (primary === "TRAVEL") return "Travel";
  if (primary === "MEDICAL") return "Health";
  if (primary === "ENTERTAINMENT") return "Subscriptions";
  if (
    primary === "GENERAL_MERCHANDISE" ||
    primary === "HOME_IMPROVEMENT" ||
    primary === "PERSONAL_CARE"
  ) {
    return "Shopping";
  }
  if (/payroll|deposit|interest/i.test(description)) return "Income";
  if (/payment|transfer/i.test(description)) return "Transfer";
  return "Misc";
}

function shouldExcludeTransaction(category: string, description: string) {
  return (
    category === "Transfer" ||
    /credit card payment|payment thank you|internal transfer/i.test(description)
  );
}

function merchantVisual(merchant: string) {
  const palette = [
    "#376b55",
    "#2b6385",
    "#8a5f3d",
    "#7f557f",
    "#95534d",
    "#596a3c",
  ];
  const words = merchant.split(/\s+/).filter(Boolean);
  const text = words
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  const hash = [...merchant].reduce(
    (total, character) => total + character.charCodeAt(0),
    0,
  );
  return { text, color: palette[hash % palette.length] };
}

async function safePlaidUserId(userId: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(userId),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 48);
}
