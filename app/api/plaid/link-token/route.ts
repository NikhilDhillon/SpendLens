import { env } from "cloudflare:workers";
import { z } from "zod";
import { getDb, run } from "@/db";
import { requireApiUser } from "@/lib/auth";
import {
  plaidEnvironment,
  tokenEnvironment,
  usesRealBanks,
} from "@/lib/bank-mode";
import {
  createPlaidLinkToken,
  hasPlaidKeys,
  missingPlaidSettings,
  plaidErrorMessage,
} from "@/lib/plaid";
import { decryptToken } from "@/lib/token-crypto";

/** With an accountId, Link repairs that account's existing connection. */
const bodySchema = z.object({ accountId: z.string().min(1).optional() });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = bodySchema.parse(JSON.parse((await request.text()) || "{}"));
    if (!usesRealBanks() && !hasPlaidKeys()) {
      return Response.json({ mode: "demo", linkToken: null });
    }
    const missing = missingPlaidSettings();
    if (missing.length > 0) {
      return Response.json(
        { error: `Bank connections need ${missing.join(", ")} to be set` },
        { status: 503 },
      );
    }

    let accessToken: string | undefined;
    if (body.accountId) {
      const db = getDb();
      const [account] = await run(
        db
          .from("accounts")
          .select("plaid_item_id")
          .eq("id", body.accountId)
          .eq("user_id", user.id),
      );
      const [item] = account
        ? await run(
            db
              .from("plaid_items")
              .select("access_token_encrypted")
              .eq("id", account.plaid_item_id)
              .eq("user_id", user.id),
          )
        : [];
      if (!item?.access_token_encrypted) {
        return Response.json({ error: "Connection not found" }, { status: 404 });
      }
      accessToken = await decryptToken(
        item.access_token_encrypted,
        env.TOKEN_ENCRYPTION_KEY!,
      );
      if (tokenEnvironment(accessToken) !== plaidEnvironment()) {
        return Response.json(
          { error: "This connection belongs to a different Plaid environment" },
          { status: 409 },
        );
      }
    }

    const linkToken = await createPlaidLinkToken(user.id, accessToken);
    return Response.json({ mode: "plaid", linkToken });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid request" }, { status: 400 });
    }
    return Response.json(
      { error: plaidErrorMessage(error, "Unable to start Plaid") },
      { status: 500 },
    );
  }
}
