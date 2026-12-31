import { z } from "zod";
import { getDb, run } from "@/db";
import { requireApiUser } from "@/lib/auth";
import { MAX_PEOPLE } from "@/lib/splits";

const transactionId = z.string().min(1).max(180);
const payloadSchema = z.union([
  z.strictObject({
    transactionId,
    /** Everyone sharing it, the user included. 1 means it isn't split. */
    people: z.number().int().min(1).max(MAX_PEOPLE),
    always: z.boolean(),
  }),
  z.strictObject({ transactionId, share: z.number().min(0).max(10_000_000) }),
]);

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const payload = payloadSchema.parse(await request.json());
    const db = getDb();
    const [transaction] = await run(
      db
        .from("transactions")
        .select("amount")
        .eq("id", payload.transactionId)
        .eq("user_id", user.id),
    );
    if (!transaction) {
      return Response.json({ error: "Transaction not found" }, { status: 404 });
    }
    if (
      transaction.amount >= 0 ||
      ("share" in payload && payload.share > -transaction.amount)
    ) {
      return Response.json({ error: "Invalid split" }, { status: 400 });
    }

    await run(
      db.from("transaction_splits").upsert(
        {
          user_id: user.id,
          transaction_id: payload.transactionId,
          people: "people" in payload ? payload.people : null,
          my_share: "share" in payload ? payload.share : null,
          always: "people" in payload && payload.always,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,transaction_id" },
      ),
    );
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid split" }, { status: 400 });
    }
    return Response.json({ error: "Unable to save the split" }, { status: 500 });
  }
}
