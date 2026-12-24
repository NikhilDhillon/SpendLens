import { env } from "cloudflare:workers";
import { z } from "zod";
import { getDb, run } from "@/db";
import { requireApiUser } from "@/lib/auth";
import {
  plaidEnvironment,
  tokenEnvironment,
  usesRealBanks,
} from "@/lib/bank-mode";
import { needsReconnect } from "@/lib/plaid";
import { syncPlaidItem } from "@/lib/plaid-sync";
import { decryptToken } from "@/lib/token-crypto";

const STALE_AFTER_MS = 6 * 60 * 60 * 1000;
/** With onlyStale, connections synced in the last few hours are left alone. */
const bodySchema = z.object({ onlyStale: z.boolean().default(false) });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = bodySchema.parse(JSON.parse((await request.text()) || "{}"));
    const environment = plaidEnvironment();
    const db = getDb();
    const items = await run(
      db
        .from("plaid_items")
        .select()
        .eq("user_id", user.id)
        .not("access_token_encrypted", "is", null)
        .order("id"),
    );
    const result = {
      synced: 0,
      historyPending: false,
      failed: [] as Array<{ institution: string; needsReconnect: boolean }>,
      mode: items.length > 0 ? "plaid" : "demo",
    };
    if (items.length === 0) return Response.json(result);
    if (!env.TOKEN_ENCRYPTION_KEY) {
      return Response.json(
        { error: "TOKEN_ENCRYPTION_KEY is required to sync bank connections" },
        { status: 503 },
      );
    }

    // One bank being down must not stop the others from updating.
    for (const item of items) {
      const isFresh =
        item.sync_cursor !== null &&
        item.last_synced_at !== null &&
        Date.now() - new Date(item.last_synced_at).getTime() < STALE_AFTER_MS;
      if (body.onlyStale && isFresh) continue;
      try {
        const accessToken = await decryptToken(
          item.access_token_encrypted!,
          env.TOKEN_ENCRYPTION_KEY,
        );
        if (tokenEnvironment(accessToken) !== environment) {
          // Leftover test connections are fake money; real ones are kept.
          if (usesRealBanks()) {
            await run(
              db
                .from("plaid_items")
                .delete()
                .eq("id", item.id)
                .eq("user_id", user.id),
            );
            result.synced += 1;
          }
          continue;
        }
        const sync = await syncPlaidItem({
          userId: user.id,
          itemRecordId: item.id,
          institutionName: item.institution_name,
          accessToken,
          cursor: item.sync_cursor,
        });
        result.synced += 1;
        result.historyPending ||= sync.historyPending;
      } catch (error) {
        result.failed.push({
          institution: item.institution_name,
          needsReconnect: needsReconnect(error),
        });
      }
    }
    return Response.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid sync request" }, { status: 400 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to sync" },
      { status: 500 },
    );
  }
}
