import { and, eq } from "drizzle-orm";
import type { RemovedTransaction, Transaction as PlaidTransaction } from "plaid";
import { getDb } from "@/db";
import {
  categoryOverrides,
  plaidItems,
  transactions,
} from "@/db/schema";
import { getPlaidClient, mapPlaidTransaction } from "@/lib/plaid";

type SyncResult = {
  added: number;
  modified: number;
  removed: number;
  cursor: string;
};

export async function syncPlaidItem(input: {
  userId: string;
  itemRecordId: string;
  accessToken: string;
  cursor: string | null;
}): Promise<SyncResult> {
  try {
    return await runSync(input);
  } catch (error) {
    if (isPaginationMutation(error)) {
      return runSync(input);
    }
    await getDb()
      .update(plaidItems)
      .set({ status: "attention", updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(plaidItems.id, input.itemRecordId),
          eq(plaidItems.userId, input.userId),
        ),
      );
    throw error;
  }
}

async function runSync(input: {
  userId: string;
  itemRecordId: string;
  accessToken: string;
  cursor: string | null;
}): Promise<SyncResult> {
  const client = getPlaidClient();
  let cursor = input.cursor ?? undefined;
  let hasMore = true;
  const added: PlaidTransaction[] = [];
  const modified: PlaidTransaction[] = [];
  const removed: RemovedTransaction[] = [];

  while (hasMore) {
    const response = await client.transactionsSync({
      access_token: input.accessToken,
      cursor,
      count: 100,
      options: { include_original_description: true },
    });
    added.push(...response.data.added);
    modified.push(...response.data.modified);
    removed.push(...response.data.removed);
    cursor = response.data.next_cursor;
    hasMore = response.data.has_more;
  }

  const db = getDb();
  const overrides = await db
    .select()
    .from(categoryOverrides)
    .where(eq(categoryOverrides.userId, input.userId));
  const overridesByTransaction = new Map(
    overrides.map((override) => [
      override.transactionId,
      override.selectedCategory,
    ]),
  );

  for (const transaction of [...added, ...modified]) {
    const internalId = `${input.userId}:${transaction.transaction_id}`;
    const mapped = mapPlaidTransaction(
      transaction,
      input.userId,
      overridesByTransaction.get(internalId),
    );
    await db
      .insert(transactions)
      .values(mapped)
      .onConflictDoUpdate({
        target: transactions.id,
        set: {
          accountId: mapped.accountId,
          pendingTransactionId: mapped.pendingTransactionId,
          date: mapped.date,
          authorizedDate: mapped.authorizedDate,
          merchant: mapped.merchant,
          description: mapped.description,
          category: mapped.category,
          amount: mapped.amount,
          status: mapped.status,
          excluded: mapped.excluded,
          logoText: mapped.logoText,
          logoColor: mapped.logoColor,
          updatedAt: mapped.updatedAt,
        },
      });
  }

  for (const transaction of removed) {
    await db
      .delete(transactions)
      .where(
        and(
          eq(transactions.userId, input.userId),
          eq(transactions.plaidTransactionId, transaction.transaction_id),
        ),
      );
  }

  const now = new Date().toISOString();
  await db
    .update(plaidItems)
    .set({
      syncCursor: cursor ?? null,
      status: "healthy",
      lastSyncedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(plaidItems.id, input.itemRecordId),
        eq(plaidItems.userId, input.userId),
      ),
    );

  return {
    added: added.length,
    modified: modified.length,
    removed: removed.length,
    cursor: cursor ?? "",
  };
}

function isPaginationMutation(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const response = "response" in error ? error.response : undefined;
  if (!response || typeof response !== "object" || !("data" in response)) {
    return false;
  }
  const data = response.data;
  return Boolean(
    data &&
      typeof data === "object" &&
      "error_code" in data &&
      data.error_code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION",
  );
}
