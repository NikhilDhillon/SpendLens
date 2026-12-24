import { env } from "cloudflare:workers";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

/** Supabase's default limit on the rows one request returns. */
const PAGE_SIZE = 1000;

export function missingSupabaseSettings() {
  return (["SUPABASE_URL", "SUPABASE_SECRET_KEY"] as const).filter(
    (name) => !env[name],
  );
}

/**
 * Server-only database access over HTTPS, since the host may not allow raw
 * Postgres connections. The secret key bypasses Row Level Security, so every
 * query must filter by the signed-in user's id.
 */
export function getDb() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Supabase is not configured");
  }
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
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

export function listTransactions(userId: string) {
  const db = getDb();
  return runAll((from, to) =>
    db
      .from("transactions")
      .select()
      .eq("user_id", userId)
      .order("date", { ascending: false })
      .order("id")
      .range(from, to),
  );
}
