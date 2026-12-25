import { z } from "zod";
import { getDb, run } from "@/db";
import { ensureProfile } from "@/db/seed";
import { requireApiUser } from "@/lib/auth";
import { LAST_START_DAY } from "@/lib/months";
import { getAuth } from "@/lib/supabase-auth";

const payloadSchema = z.union([
  z.object({ aiEnabled: z.boolean() }),
  z.object({ monthStartDay: z.number().int().min(1).max(LAST_START_DAY) }),
]);

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const payload = payloadSchema.parse(await request.json());

    if ("monthStartDay" in payload) {
      // Kept with their sign-in, so it follows them to every device.
      const auth = await getAuth();
      const { error } = await auth.updateUser({
        data: { month_start_day: payload.monthStartDay },
      });
      if (error) throw error;
      return Response.json({ monthStartDay: payload.monthStartDay });
    }

    await ensureProfile(user);
    const saved = await run(
      getDb()
        .from("profiles")
        .update({
          ai_enabled: payload.aiEnabled,
          updated_at: new Date().toISOString(),
        })
        .eq("id", user.id)
        .select("ai_enabled")
        .single(),
    );

    return Response.json({ aiEnabled: saved.ai_enabled });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid settings update" }, { status: 400 });
    }
    return Response.json({ error: "Unable to save settings" }, { status: 500 });
  }
}
