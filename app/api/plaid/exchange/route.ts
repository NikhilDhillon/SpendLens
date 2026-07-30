import { env } from "cloudflare:workers";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { ensureSchema } from "@/db/ensure-schema";
import { getDb } from "@/db";
import { ensureUserSeeded } from "@/db/seed";
import { accounts, plaidItems } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import {
  getPlaidClient,
  institutionVisual,
  mapPlaidAccount,
} from "@/lib/plaid";
import { syncPlaidItem } from "@/lib/plaid-sync";
import { encryptToken } from "@/lib/token-crypto";

const bodySchema = z.object({
  publicToken: z.string().min(1),
  institution: z
    .object({
      id: z.string().nullable().optional(),
      name: z.string().min(1),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    if (!env.TOKEN_ENCRYPTION_KEY) {
      return Response.json(
        { error: "TOKEN_ENCRYPTION_KEY is required for Plaid connections" },
        { status: 503 },
      );
    }
    const body = bodySchema.parse(await request.json());
    await ensureSchema();
    await ensureUserSeeded(user);

    const client = getPlaidClient();
    const exchange = await client.itemPublicTokenExchange({
      public_token: body.publicToken,
    });
    const accessToken = exchange.data.access_token;
    const plaidItemId = exchange.data.item_id;
    const itemRecordId = `${user.id}:${plaidItemId}`;
    const accountResponse = await client.accountsGet({
      access_token: accessToken,
    });
    const institutionName =
      body.institution?.name ?? "Plaid Sandbox Institution";
    const visual = institutionVisual(institutionName);
    const encryptedToken = await encryptToken(
      accessToken,
      env.TOKEN_ENCRYPTION_KEY,
    );
    const now = new Date().toISOString();
    const db = getDb();

    await db
      .insert(plaidItems)
      .values({
        id: itemRecordId,
        userId: user.id,
        plaidItemId,
        institutionId:
          body.institution?.id ?? accountResponse.data.item.institution_id,
        institutionName,
        institutionShort: visual.short,
        accessTokenEncrypted: encryptedToken,
        status: "healthy",
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: plaidItems.id,
        set: {
          institutionName,
          institutionShort: visual.short,
          accessTokenEncrypted: encryptedToken,
          status: "healthy",
          updatedAt: now,
        },
      });

    for (const account of accountResponse.data.accounts) {
      const mapped = mapPlaidAccount(account, {
        userId: user.id,
        itemId: itemRecordId,
        institutionName,
        institutionShort: visual.short,
        color: visual.color,
        syncedAt: now,
      });
      await db
        .insert(accounts)
        .values(mapped)
        .onConflictDoUpdate({
          target: accounts.id,
          set: {
            name: mapped.name,
            mask: mapped.mask,
            type: mapped.type,
            balance: mapped.balance,
            available: mapped.available,
            currency: mapped.currency,
            active: true,
            lastSyncedAt: now,
            updatedAt: now,
          },
        });
    }

    const existing = await db
      .select({ cursor: plaidItems.syncCursor })
      .from(plaidItems)
      .where(
        and(eq(plaidItems.id, itemRecordId), eq(plaidItems.userId, user.id)),
      )
      .limit(1);
    const sync = await syncPlaidItem({
      userId: user.id,
      itemRecordId,
      accessToken,
      cursor: existing[0]?.cursor ?? null,
    });

    return Response.json({ connected: true, sync });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid Plaid exchange request" }, { status: 400 });
    }
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Unable to connect account",
      },
      { status: 500 },
    );
  }
}
