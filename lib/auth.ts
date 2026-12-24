import { missingSupabaseSettings } from "@/db";
import { getAuth } from "@/lib/supabase-auth";

export type SpendLensUser = {
  id: string;
  email: string;
  displayName: string;
};

/** Asks Supabase each time, so a session stops working once it is ended. */
export async function getSpendLensUser(): Promise<SpendLensUser | null> {
  const auth = await getAuth();
  const {
    data: { user },
    error,
  } = await auth.getUser();
  if (error && (!error.status || error.status >= 500)) {
    // Being offline is not the same as being signed out.
    if (error.name !== "AuthSessionMissingError") {
      console.error("Unable to check a session:", error.message);
      throw new Error("Unable to reach your account. Try again shortly.");
    }
  }
  if (!user?.email) return null;
  const name: unknown = user.user_metadata.name;
  return {
    id: user.id,
    email: user.email,
    displayName:
      typeof name === "string" && name.trim()
        ? name.trim().slice(0, 80)
        : user.email.split("@")[0],
  };
}

export async function requireApiUser() {
  if (missingSupabaseSettings().length > 0) {
    throw Response.json(
      { error: "SpendLens is not connected to its database yet" },
      { status: 503 },
    );
  }
  const user = await getSpendLensUser();
  if (!user) {
    throw Response.json({ error: "Please sign in again" }, { status: 401 });
  }
  return user;
}
