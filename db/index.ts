import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { toTransaction } from "@/lib/paid-for-me";
import { applySplits } from "@/lib/splits";
import { applyTransferChoices } from "@/lib/transfers";

/** Supabase's default limit on the rows one request returns. */
const PAGE_SIZE = 1000;

export function missingSupabaseSettings() {
  return (["SUPABASE_URL", "SUPABASE_SECRET_KEY"] as const).filter(
    (name) => !process.env[name],
  );
}

/**
 * Server-only database access over HTTPS, since the host may not allow raw
 * Postgres connections. The secret key bypasses Row Level Security, so every
 * query must filter by the signed-in user's id.
 */
export function getDb() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
    throw new Error("Supabase is not configured");
  }
  return createClient<Database>(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

type Result<T> = { data: T; error: { message: string } | null };

/** Returns a query's data, or throws without exposing database details. */
export async function run<T>(query: PromiseLike<Result<T>>) {
  const { data, error } = await query;
  if (error) {
    console.error("Database request failed:", error.message);
    throw new Error("Unable to reach your saved data. Try again shortly.");
  }
  return data as NonNullable<T>;
}

/** Reads every row, however many pages that takes. */
export async function runAll<T>(
  page: (from: number, to: number) => PromiseLike<Result<T[] | null>>,
) {
  const rows: T[] = [];
  for (;;) {
    const next = await run(page(rows.length, rows.length + PAGE_SIZE - 1));
    rows.push(...next);
    if (next.length < PAGE_SIZE) return rows;
  }
}

/** The API's code for a table that does not exist. */
const MISSING_TABLE = "PGRST205";

/** A user's transactions, with their choices about transfers and splits applied. */
export async function listTransactions(userId: string) {
  const db = getDb();
  const [transactions, choices, splits] = await Promise.all([
    runAll((from, to) =>
      db
        .from("transactions")
        .select()
        .eq("user_id", userId)
        .order("date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    runAll((from, to) =>
      db
        .from("category_overrides")
        .select("transaction_id, original_category, selected_category, updated_at")
        .eq("user_id", userId)
        .order("transaction_id")
        .range(from, to),
    ),
    runAll(async (from, to) => {
      const result = await db
        .from("transaction_splits")
        .select("transaction_id, people, my_share, always")
        .eq("user_id", userId)
        .order("transaction_id")
        .range(from, to);
      // Everything else should still load before the splits migration is run.
      return result.error?.code === MISSING_TABLE
        ? { data: [], error: null }
        : result;
    }),
  ]);
  return applySplits(applyTransferChoices(transactions, choices), splits);
}

/** Expenses other people paid for the user, ready to sit beside their own. */
export async function listPaidForMe(userId: string) {
  const db = getDb();
  const rows = await runAll(async (from, to) => {
    const result = await db
      .from("paid_for_me")
      .select("id, date, merchant, category, amount, paid_by")
      .eq("user_id", userId)
      .order("date", { ascending: false })
      .order("id")
      .range(from, to);
    // Everything else should still load before this table's migration is run.
    return result.error?.code === MISSING_TABLE
      ? { data: [], error: null }
      : result;
  });
  return rows.map(({ paid_by, ...row }) =>
    toTransaction({ ...row, paidBy: paid_by }),
  );
}
