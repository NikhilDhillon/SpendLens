import { desc, eq } from "drizzle-orm";
import { ensureSchema } from "@/db/ensure-schema";
import { getDb } from "@/db";
import { ensureUserSeeded } from "@/db/seed";
import { accounts, plaidItems, transactions, users } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";

export async function GET() {
  try {
    const user = await requireApiUser();
    await ensureSchema();
    await ensureUserSeeded(user);
    const db = getDb();

    const [accountRows, transactionRows, itemRows, userRows] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, user.id)),
      db
        .select()
        .from(transactions)
        .where(eq(transactions.userId, user.id))
        .orderBy(desc(transactions.date)),
      db.select().from(plaidItems).where(eq(plaidItems.userId, user.id)),
      db.select().from(users).where(eq(users.id, user.id)).limit(1),
    ]);

    return Response.json({
      user: {
        displayName: userRows[0]?.displayName ?? user.displayName,
        email: user.email,
        aiEnabled: userRows[0]?.aiEnabled ?? true,
      },
      accounts: accountRows.map((account) => ({
        id: account.id,
        institution: account.institutionName,
        institutionShort: account.institutionShort,
        name: account.name,
        mask: account.mask,
        type: account.type,
        balance: account.balance,
        available: account.available ?? undefined,
        currency: account.currency,
        color: account.color,
        lastSynced: relativeTime(account.lastSyncedAt),
      })),
      transactions: transactionRows.map((transaction) => ({
        id: transaction.id,
        accountId: transaction.accountId,
        date: transaction.date,
        merchant: transaction.merchant,
        description: transaction.description,
        category: transaction.category,
        amount: transaction.amount,
        status: transaction.status,
        excluded: transaction.excluded,
        logoText: transaction.logoText,
        logoColor: transaction.logoColor,
      })),
      connections: itemRows.map((item) => ({
        id: item.id,
        institution: item.institutionName,
        status: item.status,
        lastSyncedAt: item.lastSyncedAt,
      })),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to load data" },
      { status: 500 },
    );
  }
}

function relativeTime(value: string | null) {
  if (!value) return "Not yet";
  const elapsedMinutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 60_000),
  );
  if (elapsedMinutes < 1) return "Just now";
  if (elapsedMinutes < 60) return `${elapsedMinutes} minutes ago`;
  return `${Math.floor(elapsedMinutes / 60)} hours ago`;
}
