import { getDb } from "./index";
import { accounts, plaidItems, transactions, users } from "./schema";
import { demoAccounts, demoTransactions } from "@/lib/demo-data";
import type { SpendLensUser } from "@/lib/auth";
import { eq } from "drizzle-orm";

const DEMO_ITEM_TD = "item-demo-td";
const DEMO_ITEM_EQ = "item-demo-eq";

export async function ensureUserSeeded(user: SpendLensUser) {
  const db = getDb();
  await db
    .insert(users)
    .values({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        displayName: user.displayName,
        updatedAt: new Date().toISOString(),
      },
    });

  const existingTransactions = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.userId, user.id))
    .limit(1);
  if (existingTransactions.length > 0) return;

  const now = new Date().toISOString();
  await db
    .insert(plaidItems)
    .values([
      {
        id: `${user.id}:${DEMO_ITEM_TD}`,
        userId: user.id,
        plaidItemId: DEMO_ITEM_TD,
        institutionId: "ins_43",
        institutionName: "TD Canada Trust",
        institutionShort: "TD",
        status: "healthy",
        lastSyncedAt: now,
      },
      {
        id: `${user.id}:${DEMO_ITEM_EQ}`,
        userId: user.id,
        plaidItemId: DEMO_ITEM_EQ,
        institutionId: "ins_demo_eq",
        institutionName: "EQ Bank",
        institutionShort: "EQ",
        status: "healthy",
        lastSyncedAt: now,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(accounts)
    .values(
      demoAccounts.map((account) => ({
        id: `${user.id}:${account.id}`,
        userId: user.id,
        plaidItemId:
          account.institutionShort === "EQ"
            ? `${user.id}:${DEMO_ITEM_EQ}`
            : `${user.id}:${DEMO_ITEM_TD}`,
        plaidAccountId: account.id,
        institutionName: account.institution,
        institutionShort: account.institutionShort,
        name: account.name,
        mask: account.mask,
        type: account.type,
        balance: account.balance,
        available: account.available,
        currency: account.currency,
        color: account.color,
        lastSyncedAt: now,
      })),
    )
    .onConflictDoNothing();

  const seededTransactions = demoTransactions.map((transaction) => ({
    ...transaction,
    id: `${user.id}:${transaction.id}`,
    accountId: `${user.id}:${transaction.accountId}`,
    userId: user.id,
    plaidTransactionId: transaction.id,
  }));
  for (let index = 0; index < seededTransactions.length; index += 5) {
    await db
      .insert(transactions)
      .values(seededTransactions.slice(index, index + 5))
      .onConflictDoNothing();
  }
}
