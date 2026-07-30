import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureSchema } from "@/db/ensure-schema";
import { getDb } from "@/db";
import { accounts, plaidItems } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { getPlaidClient } from "@/lib/plaid";
import { decryptToken } from "@/lib/token-crypto";

const bodySchema = z.object({
  accountId: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = bodySchema.parse(await request.json());
    await ensureSchema();
    const db = getDb();
    const account = await db
      .select({ itemRecordId: accounts.plaidItemId })
      .from(accounts)
      .where(
        and(eq(accounts.id, body.accountId), eq(accounts.userId, user.id)),
      )
      .limit(1);
    if (!account[0]) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    const item = await db
      .select()
      .from(plaidItems)
      .where(
        and(
          eq(plaidItems.id, account[0].itemRecordId),
          eq(plaidItems.userId, user.id),
        ),
      )
      .limit(1);
    if (!item[0]) {
      return Response.json({ error: "Connection not found" }, { status: 404 });
    }

    if (item[0].accessTokenEncrypted) {
      if (!env.TOKEN_ENCRYPTION_KEY) {
        return Response.json(
          { error: "Token encryption key is unavailable" },
          { status: 503 },
        );
      }
      const accessToken = await decryptToken(
        item[0].accessTokenEncrypted,
        env.TOKEN_ENCRYPTION_KEY,
      );
      await getPlaidClient().itemRemove({ access_token: accessToken });
    }

    await db
      .delete(plaidItems)
      .where(
        and(
          eq(plaidItems.id, item[0].id),
          eq(plaidItems.userId, user.id),
        ),
      );
    return Response.json({ disconnected: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid account" }, { status: 400 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to disconnect" },
      { status: 500 },
    );
  }
}
