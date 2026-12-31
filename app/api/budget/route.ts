import { z } from "zod";
import { getDb, run } from "@/db";
import { ensureProfile } from "@/db/seed";
import { requireApiUser } from "@/lib/auth";
import { MAX_FIXED_EXPENSES, MAX_PAID_MONTHS } from "@/lib/budget";

const money = z.number().positive().max(10_000_000);
const payloadSchema = z.object({
  /** Null removes it. */
  budget: z
    .object({
      amount: money,
      fixedExpenses: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(60),
            amount: money,
            match: z.string().min(1).max(200).optional(),
            paidMonths: z
              .array(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/))
              .max(MAX_PAID_MONTHS)
              .optional(),
          }),
        )
        .max(MAX_FIXED_EXPENSES),
    })
    .nullable(),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const { budget } = payloadSchema.parse(await request.json());
    const db = getDb();
    if (!budget) {
      await run(db.from("budgets").delete().eq("user_id", user.id));
      return Response.json({ budget });
    }
    await ensureProfile(user);
    await run(
      db.from("budgets").upsert(
        {
          user_id: user.id,
          amount: budget.amount,
          fixed_expenses: budget.fixedExpenses,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      ),
    );
    return Response.json({ budget });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid budget" }, { status: 400 });
    }
    return Response.json({ error: "Unable to save the budget" }, { status: 500 });
  }
}
