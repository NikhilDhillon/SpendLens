import { env } from "cloudflare:workers";
import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { cookies, headers } from "next/headers";

type CookieStore = {
  getAll: () => { name: string; value: string }[];
  setAll: SetAllCookies;
};

/** Signs people in and out. Read and write data with getDb() instead. */
export function createAuthClient(requestHeaders: Headers, store: CookieStore) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Supabase is not configured");
  }
  // Lets Supabase limit attempts per visitor instead of per server. It needs
  // "IP address forwarding" to be on in the project's Auth rate limits.
  const ip = requestHeaders.get("cf-connecting-ip");
  return createServerClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    cookieOptions: {
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      // Not every browser accepts Secure cookies over http on localhost.
      secure: !/^(localhost|127\.0\.0\.1)(:|$)/.test(
        requestHeaders.get("host") ?? "",
      ),
    },
    cookies: store,
    global: ip ? { headers: { "sb-forwarded-for": ip } } : undefined,
  });
}

/** The auth client for the current page or API request. */
export async function getAuth() {
  const [requestHeaders, store] = await Promise.all([headers(), cookies()]);
  const client = createAuthClient(requestHeaders, {
    getAll: () => store.getAll(),
    setAll: (changes) => {
      try {
        for (const { name, value, options } of changes) {
          store.set(name, value, options);
        }
      } catch {
        // Pages cannot set cookies. proxy.ts has already refreshed them.
      }
    },
  });
  return client.auth;
}
