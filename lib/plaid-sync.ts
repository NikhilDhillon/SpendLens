import {
  TransactionsUpdateStatus,
  type RemovedTransaction,
  type Transaction as PlaidTransaction,
} from "plaid";
import { getDb, run, runAll } from "@/db";
import {
  getPlaidClient,
  institutionVisual,
  mapPlaidAccount,
  mapPlaidTransaction,
  needsReconnect,
  plaidErrorCode,
} from "@/lib/plaid";

export type SyncResult = {
  added: number;
  modified: number;
  removed: number;
  /** Plaid is still collecting older transactions, so sync again shortly. */
  historyPending: boolean;
};

type SyncInput = {
  userId: string;
  itemRecordId: string;
  institutionName: string;
  accessToken: string;
  cursor: string | null;
};

export async function syncPlaidItem(input: SyncInput): Promise<SyncResult> {
  try {
    try {
      return await runSync(input);
    } catch (error) {
      if (
        plaidErrorCode(error) !== "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"
      ) {
        throw error;
      }
      return await runSync(input);
    }
  } catch (error) {
    await run(
      getDb()
        .from("plaid_items")
        .update({
          status: needsReconnect(error) ? "reconnect" : "attention",
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.itemRecordId)
        .eq("user_id", input.userId),
    );
    throw error;
  }
}

/** Saves the connection's accounts with their current balances. */
async function refreshAccounts(input: SyncInput) {
  const response = await getPlaidClient().accountsGet({
    access_token: input.accessToken,
  });
  const visual = institutionVisual(input.institutionName);
  const now = new Date().toISOString();
  if (response.data.accounts.length === 0) return;
  await run(
    getDb()
      .from("accounts")
      .upsert(
        response.data.accounts.map((account) =>
          mapPlaidAccount(account, {
            userId: input.userId,
            itemId: input.itemRecordId,
            institutionName: input.institutionName,
            institutionShort: visual.short,
            color: visual.color,
            syncedAt: now,
          }),
        ),
      ),
  );
}

async function runSync(input: SyncInput): Promise<SyncResult> {
  const client = getPlaidClient();
  // Accounts first: transactions can only be saved against a known account.
  await refreshAccounts(input);

  let cursor = input.cursor ?? undefined;
  let hasMore = true;
  let historyPending = false;
  const added: PlaidTransaction[] = [];
  const modified: PlaidTransaction[] = [];
  const removed: RemovedTransaction[] = [];

  while (hasMore) {
    const response = await client.transactionsSync({
      access_token: input.accessToken,
      cursor,
      count: 500,
      options: { include_original_description: true },
    });
    added.push(...response.data.added);
    modified.push(...response.data.modified);
    removed.push(...response.data.removed);
    cursor = response.data.next_cursor || undefined;
    hasMore = response.data.has_more;
    const status = response.data.transactions_update_status;
    historyPending =
      status === TransactionsUpdateStatus.NotReady ||
      status === TransactionsUpdateStatus.InitialUpdateComplete;
  }

  const db = getDb();
  const overrides = await runAll((from, to) =>
    db
      .from("category_overrides")
      .select("transaction_id, selected_category")
      .eq("user_id", input.userId)
      .order("transaction_id")
      .range(from, to),
  );
  const overridesByTransaction = new Map(
    overrides.map((override) => [
      override.transaction_id,
      override.selected_category,
    ]),
  );

  // Keyed by id because one save cannot update the same transaction twice.
  const rows = new Map(
    [...added, ...modified].map((transaction) => {
      const row = mapPlaidTransaction(
        transaction,
        input.userId,
        overridesByTransaction.get(
          `${input.userId}:${transaction.transaction_id}`,
        ),
      );
      return [row.id, row];
    }),
  );
  await run(
    db.rpc("save_plaid_sync", {
      p_user_id: input.userId,
      p_item_id: input.itemRecordId,
      p_transactions: [...rows.values()],
      p_removed: removed.map((transaction) => transaction.transaction_id),
      p_cursor: cursor ?? null,
    }),
  );

  return {
    added: added.length,
    modified: modified.length,
    removed: removed.length,
    historyPending,
  };
}
