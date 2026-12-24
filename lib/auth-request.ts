import { isAuthError } from "@supabase/supabase-js";
import { z } from "zod";
import { missingSupabaseSettings } from "@/db";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email is too long")
  .pipe(z.email("Enter a valid email address"));

export const newPasswordSchema = z
  .string()
  .min(10, "Use at least 10 characters for your password")
  .max(72, "Use at most 72 characters for your password");

const messages: Record<string, [status: number, message: string]> = {
  invalid_credentials: [401, "Email or password is incorrect"],
  email_not_confirmed: [
    403,
    "Confirm your email first. Check your inbox for the link.",
  ],
  user_already_exists: [
    409,
    "That email already has an account. Sign in instead.",
  ],
  email_exists: [409, "That email already has an account. Sign in instead."],
  weak_password: [400, "Choose a stronger password"],
  same_password: [400, "Choose a password you haven't used here before"],
  email_address_invalid: [400, "Enter a valid email address"],
  email_address_not_authorized: [
    503,
    "SpendLens can't send email to that address yet",
  ],
  signup_disabled: [403, "New accounts are turned off"],
};

/**
 * Rejects auth requests that another website sent from someone's browser, and
 * returns this site's own origin for links in emails.
 */
export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    new URL(request.url).host;
  if (origin && URL.canParse(origin) && new URL(origin).host === host) {
    return new URL(origin).origin;
  }
  throw Response.json({ error: "Request not allowed" }, { status: 403 });
}

/** Runs an auth action and turns anything that goes wrong into a response. */
export async function handleAuth(
  request: Request,
  fallback: string,
  action: (origin: string) => Promise<Response>,
) {
  try {
    const origin = requireSameOrigin(request);
    if (missingSupabaseSettings().length > 0) {
      return Response.json(
        { error: "SpendLens is not connected to its database yet" },
        { status: 503 },
      );
    }
    return await action(origin);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0].message }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return Response.json({ error: "Invalid request" }, { status: 400 });
    }
    if (isAuthError(error)) {
      const known = messages[error.code ?? ""];
      if (known) return Response.json({ error: known[1] }, { status: known[0] });
      if (error.status === 429) {
        return Response.json(
          { error: "Too many attempts. Wait a few minutes and try again." },
          { status: 429 },
        );
      }
    }
    console.error(fallback, error);
    return Response.json({ error: fallback }, { status: 500 });
  }
}
