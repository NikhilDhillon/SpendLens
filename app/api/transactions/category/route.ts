import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureSchema } from "@/db/ensure-schema";
import { getDb } from "@/db";
import { categoryOverrides, transactions } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";

const payloadSchema = z.object({
  transactionId: z.string().min(1).max(180),
  category: z.string().min(1).max(80),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const payload = payloadSchema.parse(await request.json());
    await ensureSchema();
    const db = getDb();
    const [transaction] = await db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.id, payload.transactionId),
          eq(transactions.userId, user.id),
        ),
      )
      .limit(1);

    if (!transaction) {
      return Response.json({ error: "Transaction not found" }, { status: 404 });
    }

    const now = new Date().toISOString();
    await db.batch([
      db
        .insert(categoryOverrides)
        .values({
          id: `${user.id}:${payload.transactionId}`,
          userId: user.id,
          transactionId: payload.transactionId,
          originalCategory: transaction.category,
          selectedCategory: payload.category,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            categoryOverrides.userId,
            categoryOverrides.transactionId,
          ],
          set: {
            selectedCategory: payload.category,
            updatedAt: now,
          },
        }),
      db
        .update(transactions)
        .set({ category: payload.category, updatedAt: now })
        .where(
          and(
            eq(transactions.id, payload.transactionId),
            eq(transactions.userId, user.id),
          ),
        ),
    ]);

    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid category update" }, { status: 400 });
    }
    return Response.json({ error: "Unable to update category" }, { status: 500 });
  }
}
