import { z } from "zod";
import { emailSchema, handleAuth } from "@/lib/auth-request";
import { getAuth } from "@/lib/supabase-auth";

const bodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(200),
});

export function POST(request: Request) {
  return handleAuth(request, "Unable to sign in", async () => {
    const credentials = bodySchema.parse(await request.json());
    const auth = await getAuth();
    const { error } = await auth.signInWithPassword(credentials);
    if (error) throw error;
    return Response.json({ next: "/" });
  });
}
