import { z } from "zod";
import { getDb, run } from "@/db";
import { ensureProfile } from "@/db/seed";
import { requireApiUser } from "@/lib/auth";
import { normalizeSpendingCategory } from "@/lib/finance";

const id = z.uuid();
const payloadSchema = z.strictObject({
  /** Only when changing one that was saved before. */
  id: id.optional(),
  date: z.iso.date(),
  merchant: z.string().trim().min(1).max(80),
  category: z
    .string()
    .refine((category) => normalizeSpendingCategory(category) === category),
  amount: z.number().min(0.01).max(10_000_000),
  paidBy: z.string().trim().min(1).max(60),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const payload = payloadSchema.parse(await request.json());
    const db = getDb();
    const values = {
      date: payload.date,
      merchant: payload.merchant,
      category: payload.category,
      amount: payload.amount,
      paid_by: payload.paidBy,
    };
    if (!payload.id) await ensureProfile(user);
    const [saved] = await run(
      payload.id
        ? db
            .from("paid_for_me")
            .update({ ...values, updated_at: new Date().toISOString() })
            .eq("id", payload.id)
            .eq("user_id", user.id)
            .select("id")
        : db
            .from("paid_for_me")
            .insert({ ...values, user_id: user.id })
            .select("id"),
    );
    if (!saved) {
      return Response.json({ error: "Expense not found" }, { status: 404 });
    }
    return Response.json({ id: saved.id });
  } catch (error) {
    return failure(error, "Unable to save the expense");
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiUser();
    const payload = z.strictObject({ id }).parse(await request.json());
    await run(
      getDb()
        .from("paid_for_me")
        .delete()
        .eq("id", payload.id)
        .eq("user_id", user.id),
    );
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error, "Unable to delete the expense");
  }
}

function failure(error: unknown, message: string) {
  if (error instanceof Response) return error;
  if (error instanceof z.ZodError || error instanceof SyntaxError) {
    return Response.json({ error: "Invalid expense" }, { status: 400 });
  }
  return Response.json({ error: message }, { status: 500 });
}
