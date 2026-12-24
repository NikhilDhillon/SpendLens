import { env } from "cloudflare:workers";
import { z } from "zod";
import { getDb, run } from "@/db";
import { ensureUserSeeded } from "@/db/seed";
import { requireApiUser } from "@/lib/auth";
import {
  getPlaidClient,
  institutionVisual,
  missingPlaidSettings,
  plaidErrorMessage,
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
  accounts: z
    .array(z.object({ name: z.string(), mask: z.string().nullable() }))
    .max(100)
    .default([]),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const missing = missingPlaidSettings();
    if (missing.length > 0) {
      return Response.json(
        { error: `Bank connections need ${missing.join(", ")} to be set` },
        { status: 503 },
      );
    }
    const body = bodySchema.parse(await request.json());
    await ensureUserSeeded(user);
    const db = getDb();

    // Linking the same accounts twice would double every balance and purchase.
    if (body.institution?.id && body.accounts.length > 0) {
      const items = await run(
        db
          .from("plaid_items")
          .select("id")
          .eq("user_id", user.id)
          .eq("institution_id", body.institution.id)
          .not("access_token_encrypted", "is", null),
      );
      const connected = await run(
        db
          .from("accounts")
          .select("name, mask")
          .eq("user_id", user.id)
          .in(
            "plaid_item_id",
            items.map((item) => item.id),
          ),
      );
      const duplicate = body.accounts.find(({ name, mask }) =>
        connected.some((item) => item.name === name && item.mask === mask),
      );
      if (duplicate) {
        return Response.json(
          {
            error: `${duplicate.name} is already connected. To change which accounts are shared, disconnect ${body.institution.name} first.`,
          },
          { status: 409 },
        );
      }
    }

    const exchange = await getPlaidClient().itemPublicTokenExchange({
      public_token: body.publicToken,
    });
    const accessToken = exchange.data.access_token;
    const plaidItemId = exchange.data.item_id;
    const itemRecordId = `${user.id}:${plaidItemId}`;
    const institutionName = body.institution?.name ?? "Connected institution";

    // Save the connection before anything else can fail, so it can always be
    // synced or disconnected later.
    await run(
      db.from("plaid_items").insert({
        id: itemRecordId,
        user_id: user.id,
        plaid_item_id: plaidItemId,
        institution_id: body.institution?.id ?? null,
        institution_name: institutionName,
        institution_short: institutionVisual(institutionName).short,
        access_token_encrypted: await encryptToken(
          accessToken,
          env.TOKEN_ENCRYPTION_KEY!,
        ),
      }),
    );

    try {
      const sync = await syncPlaidItem({
        userId: user.id,
        itemRecordId,
        institutionName,
        accessToken,
        cursor: null,
      });
      return Response.json({
        connected: true,
        historyPending: sync.historyPending,
      });
    } catch {
      // Connected, but the first import failed. The client syncs again.
      return Response.json({ connected: true, historyPending: true });
    }
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid Plaid exchange request" }, { status: 400 });
    }
    return Response.json(
      { error: plaidErrorMessage(error, "Unable to connect account") },
      { status: 500 },
    );
  }
}
