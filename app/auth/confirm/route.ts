import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/supabase-auth";

const emailTypes: EmailOtpType[] = ["email", "signup", "recovery"];

/** Where the links in confirmation and password reset emails lead. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const type = emailTypes.find((item) => item === params.get("type"));
  const recovering =
    type === "recovery" || params.get("next") === "/reset-password";
  redirect(
    (await confirm(params, type))
      ? recovering
        ? "/reset-password"
        : "/"
      : "/sign-in?link=expired",
  );
}

async function confirm(params: URLSearchParams, type?: EmailOtpType) {
  try {
    const auth = await getAuth();
    const tokenHash = params.get("token_hash");
    if (tokenHash && type) {
      const { error } = await auth.verifyOtp({ type, token_hash: tokenHash });
      return !error;
    }
    const code = params.get("code");
    if (!code) return false;
    const { error } = await auth.exchangeCodeForSession(code);
    return !error;
  } catch (error) {
    console.error("Unable to confirm an email link", error);
    return false;
  }
}
