import { getChatGPTUser } from "@/app/chatgpt-auth";

export type SpendLensUser = {
  id: string;
  email: string;
  displayName: string;
};

export async function getSpendLensUser(): Promise<SpendLensUser | null> {
  const authenticatedUser = await getChatGPTUser();
  if (authenticatedUser) {
    return {
      id: authenticatedUser.email.toLowerCase(),
      email: authenticatedUser.email.toLowerCase(),
      displayName: authenticatedUser.fullName ?? authenticatedUser.displayName,
    };
  }

  if (process.env.NODE_ENV !== "production") {
    return {
      id: "demo@spendlens.local",
      email: "demo@spendlens.local",
      displayName: "Nikhil",
    };
  }

  return null;
}

export async function requireApiUser() {
  const user = await getSpendLensUser();
  if (!user) {
    throw new Response("Authentication required", { status: 401 });
  }
  return user;
}
