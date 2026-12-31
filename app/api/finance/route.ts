import { getDb, listPaidForMe, listTransactions, run } from "@/db";
import { ensureProfile } from "@/db/seed";
import { requireApiUser } from "@/lib/auth";

export async function GET() {
  try {
    const user = await requireApiUser();
    await ensureProfile(user);
    const db = getDb();

    const [accountRows, transactionRows, paidForMe, itemRows, profile, budgetRows] =
      await Promise.all([
        run(db.from("accounts").select().eq("user_id", user.id).order("id")),
        listTransactions(user.id),
        listPaidForMe(user.id),
        run(db.from("plaid_items").select().eq("user_id", user.id).order("id")),
        run(db.from("profiles").select().eq("id", user.id).single()),
        run(db.from("budgets").select().eq("user_id", user.id)),
      ]);
    const [budget] = budgetRows;

    const reconnectItems = new Set(
      itemRows
        .filter((item) => item.status === "reconnect")
        .map((item) => item.id),
    );

    return Response.json({
      user: {
        displayName: profile.display_name,
        email: user.email,
        aiEnabled: profile.ai_enabled,
      },
      accounts: accountRows.map((account) => ({
        id: account.id,
        institution: account.institution_name,
        institutionShort: account.institution_short,
        name: account.name,
        mask: account.mask,
        type: account.type,
        balance: account.balance,
        available: account.available ?? undefined,
        currency: account.currency,
        color: account.color,
        lastSynced: relativeTime(account.last_synced_at),
        needsReconnect: reconnectItems.has(account.plaid_item_id),
        cardDates: user.cardDates[account.id],
      })),
      transactions: [
        ...transactionRows.map((transaction) => ({
          id: transaction.id,
          accountId: transaction.account_id,
          date: transaction.date,
          merchant: transaction.merchant,
          description: transaction.description,
          category: transaction.category,
          amount: transaction.amount,
          status: transaction.status,
          excluded: transaction.excluded,
          transfer: transaction.transfer,
          countedFrom: transaction.counted_from ?? undefined,
          split: transaction.split ?? undefined,
          logoText: transaction.logo_text,
          logoColor: transaction.logo_color,
        })),
        ...paidForMe,
      ],
      budget: budget
        ? { amount: budget.amount, fixedExpenses: budget.fixed_expenses }
        : null,
      connections: itemRows.map((item) => ({
        id: item.id,
        institution: item.institution_name,
        status: item.status,
        lastSyncedAt: item.last_synced_at,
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
  const hours = Math.floor(elapsedMinutes / 60);
  if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
