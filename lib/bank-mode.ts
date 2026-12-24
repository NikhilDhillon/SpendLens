import { env } from "cloudflare:workers";

export type PlaidEnvironment = "sandbox" | "production";

/** Sandbox unless PLAID_ENV says otherwise. A typo fails loudly, never quietly. */
export function plaidEnvironment(): PlaidEnvironment {
  const value = env.PLAID_ENV?.trim().toLowerCase() || "sandbox";
  if (value !== "sandbox" && value !== "production") {
    throw new Error('PLAID_ENV must be "sandbox" or "production"');
  }
  return value;
}

/** True when SpendLens is connected to real banks, so no demo data may appear. */
export function usesRealBanks() {
  return plaidEnvironment() === "production";
}

/** Plaid access tokens name the environment that issued them. */
export function tokenEnvironment(accessToken: string): PlaidEnvironment {
  return accessToken.startsWith("access-production-") ? "production" : "sandbox";
}
