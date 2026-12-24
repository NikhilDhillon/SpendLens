import { handleAuth } from "@/lib/auth-request";
import { getAuth } from "@/lib/supabase-auth";

export function POST(request: Request) {
  return handleAuth(request, "Unable to sign out", async () => {
    const auth = await getAuth();
    const { error } = await auth.signOut({ scope: "local" });
    if (error) {
      // This browser's session is dropped even when Supabase can't be reached.
      const { data } = await auth.getSession();
      if (data.session) throw error;
      console.error("Session not ended at Supabase:", error.message);
    }
    return Response.json({ next: "/sign-in" });
  });
}
