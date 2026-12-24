import { getDb, run } from "./index";
import { demoAccounts, demoTransactions } from "@/lib/demo-data";
import type { SpendLensUser } from "@/lib/auth";
import { usesRealBanks } from "@/lib/bank-mode";

const DEMO_ITEM_TD = "item-demo-td";
const DEMO_ITEM_EQ = "item-demo-eq";

export async function ensureUserSeeded(user: SpendLensUser) {
  const db = getDb();
  await run(
    db
      .from("profiles")
      .upsert(
        { id: user.id, display_name: user.displayName },
        { onConflict: "id" },
      ),
  );

  if (usesRealBanks()) {
    // Demo rows must never sit beside real money. Their accounts and
    // transactions go with them through the foreign keys.
    await run(
      db
        .from("plaid_items")
        .delete()
        .eq("user_id", user.id)
        .like("plaid_item_id", "item-demo-%"),
    );
    return;
  }

  const existing = await run(
    db.from("transactions").select("id").eq("user_id", user.id).limit(1),
  );
  if (existing.length > 0) return;

  const now = new Date().toISOString();
  const keepExisting = { onConflict: "id", ignoreDuplicates: true };
  await run(
    db.from("plaid_items").upsert(
      [
        {
          id: `${user.id}:${DEMO_ITEM_TD}`,
          user_id: user.id,
          plaid_item_id: DEMO_ITEM_TD,
          institution_id: "ins_43",
          institution_name: "TD Canada Trust",
          institution_short: "TD",
          last_synced_at: now,
        },
        {
          id: `${user.id}:${DEMO_ITEM_EQ}`,
          user_id: user.id,
          plaid_item_id: DEMO_ITEM_EQ,
          institution_id: "ins_demo_eq",
          institution_name: "EQ Bank",
          institution_short: "EQ",
          last_synced_at: now,
        },
      ],
      keepExisting,
    ),
  );
  await run(
    db.from("accounts").upsert(
      demoAccounts.map((account) => ({
        id: `${user.id}:${account.id}`,
        user_id: user.id,
        plaid_item_id:
          account.institutionShort === "EQ"
            ? `${user.id}:${DEMO_ITEM_EQ}`
            : `${user.id}:${DEMO_ITEM_TD}`,
        plaid_account_id: account.id,
        institution_name: account.institution,
        institution_short: account.institutionShort,
        name: account.name,
        mask: account.mask,
        type: account.type,
        balance: account.balance,
        available: account.available ?? null,
        currency: account.currency,
        color: account.color,
        last_synced_at: now,
      })),
      keepExisting,
    ),
  );
  await run(
    db.from("transactions").upsert(
      demoTransactions.map((transaction) => ({
        id: `${user.id}:${transaction.id}`,
        user_id: user.id,
        account_id: `${user.id}:${transaction.accountId}`,
        plaid_transaction_id: transaction.id,
        date: transaction.date,
        merchant: transaction.merchant,
        description: transaction.description,
        category: transaction.category,
        amount: transaction.amount,
        status: transaction.status,
        excluded: transaction.excluded ?? false,
        logo_text: transaction.logoText,
        logo_color: transaction.logoColor,
      })),
      keepExisting,
    ),
  );
}
