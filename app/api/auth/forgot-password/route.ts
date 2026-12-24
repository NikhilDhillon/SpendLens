import { z } from "zod";
import { emailSchema, handleAuth } from "@/lib/auth-request";
import { getAuth } from "@/lib/supabase-auth";

const bodySchema = z.object({ email: emailSchema });

export function POST(request: Request) {
  return handleAuth(request, "Unable to send the email", async (origin) => {
    const { email } = bodySchema.parse(await request.json());
    const auth = await getAuth();
    const { error } = await auth.resetPasswordForEmail(email, {
      redirectTo: `${origin}/auth/confirm?next=/reset-password`,
    });
    if (error) throw error;
    return Response.json({
      message: `If ${email} has an account, a reset link is on its way.`,
    });
  });
}
