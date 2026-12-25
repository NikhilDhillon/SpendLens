import { z } from "zod";
import {
  emailSchema,
  handleAuth,
  newPasswordSchema,
} from "@/lib/auth-request";
import { getAuth } from "@/lib/supabase-auth";

const bodySchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80, "Name is too long"),
  email: emailSchema,
  password: newPasswordSchema,
});

export function POST(request: Request) {
  return handleAuth(request, "Unable to create your account", async (origin) => {
    const { name, email, password } = bodySchema.parse(await request.json());
    const auth = await getAuth();
    const { data, error } = await auth.signUp({
      email,
      password,
      options: { data: { name }, emailRedirectTo: `${origin}/auth/confirm` },
    });
    if (error) throw error;
    if (data.session) return Response.json({ next: "/" }, { status: 201 });
    // The same answer is given for an email that already has an account.
    return Response.json(
      { message: `Check ${email} for a link to confirm your account. Then you can connect your bank.` },
      { status: 202 },
    );
  });
}
