import { z } from "zod";
import { getDb, run } from "@/db";
import { ensureUserSeeded } from "@/db/seed";
import { requireApiUser } from "@/lib/auth";

const payloadSchema = z.object({ aiEnabled: z.boolean() });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const payload = payloadSchema.parse(await request.json());
    await ensureUserSeeded(user);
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
