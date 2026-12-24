import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { handleAuth, newPasswordSchema } from "@/lib/auth-request";
import { getAuth } from "@/lib/supabase-auth";

const bodySchema = z.object({ password: newPasswordSchema });

export function POST(request: Request) {
  return handleAuth(request, "Unable to change your password", async () => {
    const { password } = bodySchema.parse(await request.json());
    await requireApiUser();
    const auth = await getAuth();
    const { error } = await auth.updateUser({ password });
    if (error) throw error;
    // Anyone who was signed in with the old password has to sign in again.
    const others = await auth.signOut({ scope: "others" });
    if (others.error) {
      console.error("Other sessions were not ended:", others.error.message);
    }
    return Response.json({ next: "/" });
  });
}
