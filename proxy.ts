import { NextResponse, type NextRequest } from "next/server";
import { missingSupabaseSettings } from "@/db";
import { createAuthClient } from "@/lib/supabase-auth";

/** Renews an expiring session before a page loads. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (missingSupabaseSettings().length > 0) return response;

  const { auth } = createAuthClient(request.headers, {
    getAll: () => request.cookies.getAll(),
    setAll: (changes, headers) => {
      for (const { name, value } of changes) request.cookies.set(name, value);
      response = NextResponse.next({ request });
      for (const { name, value, options } of changes) {
        response.cookies.set(name, value, options);
      }
      for (const [name, value] of Object.entries(headers)) {
        response.headers.set(name, value);
      }
    },
  });
  await auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/", "/sign-in", "/sign-up", "/forgot-password", "/reset-password"],
};
