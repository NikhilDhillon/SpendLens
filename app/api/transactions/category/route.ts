import { z } from "zod";
import { getDb, run } from "@/db";
import { requireApiUser } from "@/lib/auth";

const payloadSchema = z.object({
  transactionId: z.string().min(1).max(180),
  category: z.string().min(1).max(80),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const payload = payloadSchema.parse(await request.json());
    const found = await run(
      getDb().rpc("set_transaction_category", {
        p_user_id: user.id,
        p_transaction_id: payload.transactionId,
        p_category: payload.category,
      }),
    );
    if (!found) {
      return Response.json({ error: "Transaction not found" }, { status: 404 });
    }

    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid category update" }, { status: 400 });
    }
    return Response.json({ error: "Unable to update category" }, { status: 500 });
  }
}
