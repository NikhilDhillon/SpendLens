import { z } from "zod";
import { getDb, run } from "@/db";
import { requireApiUser } from "@/lib/auth";
import { getAuth } from "@/lib/supabase-auth";

const day = z.number().int().min(1).max(31);
const payloadSchema = z.object({
  accountId: z.string().min(1),
  /** Null removes them. */
  dates: z.object({ closes: day, due: day }).nullable(),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const { accountId, dates } = payloadSchema.parse(await request.json());
    const cards = await run(
      getDb()
        .from("accounts")
        .select("id")
        .eq("user_id", user.id)
        .eq("type", "credit"),
    );
    if (!cards.some(({ id }) => id === accountId)) {
      return Response.json({ error: "Card not found" }, { status: 404 });
    }

    // Kept with their sign-in. Cards that are no longer connected drop out.
    const saved = Object.fromEntries(
      cards.flatMap(({ id }) => {
        const value = id === accountId ? dates : user.cardDates[id];
        return value ? [[id, value]] : [];
      }),
    );
    const auth = await getAuth();
    const { error } = await auth.updateUser({ data: { card_dates: saved } });
    if (error) throw error;
    return Response.json({ dates });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid card dates" }, { status: 400 });
    }
    return Response.json({ error: "Unable to save card dates" }, { status: 500 });
  }
}
