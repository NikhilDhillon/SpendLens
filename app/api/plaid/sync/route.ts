import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { ensureSchema } from "@/db/ensure-schema";
import { getDb } from "@/db";
import { plaidItems } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { syncPlaidItem } from "@/lib/plaid-sync";
import { decryptToken } from "@/lib/token-crypto";

export async function POST() {
  try {
    const user = await requireApiUser();
    await ensureSchema();
    if (!env.TOKEN_ENCRYPTION_KEY) {
      return Response.json({ synced: 0, mode: "demo" });
    }
    const items = await getDb()
      .select()
      .from(plaidItems)
      .where(eq(plaidItems.userId, user.id));
    const connectedItems = items.filter(
      (item) => item.accessTokenEncrypted !== null,
    );
    const results = [];
    for (const item of connectedItems) {
      const accessToken = await decryptToken(
        item.accessTokenEncrypted!,
        env.TOKEN_ENCRYPTION_KEY,
      );
      results.push(
        await syncPlaidItem({
          userId: user.id,
          itemRecordId: item.id,
          accessToken,
          cursor: item.syncCursor,
        }),
      );
    }
    return Response.json({ synced: results.length, results, mode: "plaid" });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to sync" },
      { status: 500 },
    );
  }
}
