import { env } from "cloudflare:workers";
import { z } from "zod";
import { getDb, run } from "@/db";
import { requireApiUser } from "@/lib/auth";
import { plaidEnvironment, tokenEnvironment } from "@/lib/bank-mode";
import {
  getPlaidClient,
  plaidErrorCode,
  plaidErrorMessage,
} from "@/lib/plaid";
import { decryptToken } from "@/lib/token-crypto";

const bodySchema = z.object({
  accountId: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = bodySchema.parse(await request.json());
    const db = getDb();
    const [account] = await run(
      db
        .from("accounts")
        .select("plaid_item_id")
        .eq("id", body.accountId)
        .eq("user_id", user.id),
    );
    if (!account) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    const [item] = await run(
      db
        .from("plaid_items")
        .select()
        .eq("id", account.plaid_item_id)
        .eq("user_id", user.id),
    );
    if (!item) {
      return Response.json({ error: "Connection not found" }, { status: 404 });
    }

    if (item.access_token_encrypted) {
      if (!env.TOKEN_ENCRYPTION_KEY) {
        return Response.json(
          { error: "Token encryption key is unavailable" },
          { status: 503 },
        );
      }
      const accessToken = await decryptToken(
        item.access_token_encrypted,
        env.TOKEN_ENCRYPTION_KEY,
      );
      const issuedBy = tokenEnvironment(accessToken);
      if (issuedBy === plaidEnvironment()) {
        try {
          await getPlaidClient().itemRemove({ access_token: accessToken });
        } catch (error) {
          // Already gone at Plaid: only our copy is left to remove.
          if (plaidErrorCode(error) !== "ITEM_NOT_FOUND") throw error;
        }
      } else if (issuedBy === "production") {
        // Deleting our only copy of the token would leave the bank connected.
        return Response.json(
          { error: "Set PLAID_ENV to production to disconnect a real bank" },
          { status: 409 },
        );
      }
    }

    await run(
      db.from("plaid_items").delete().eq("id", item.id).eq("user_id", user.id),
    );
    return Response.json({ disconnected: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid account" }, { status: 400 });
    }
    return Response.json(
      { error: plaidErrorMessage(error, "Unable to disconnect") },
      { status: 500 },
    );
  }
}
