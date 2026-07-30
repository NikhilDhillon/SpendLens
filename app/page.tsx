import { SpendLensApp } from "./spendlens-app";
import { requireChatGPTUser } from "./chatgpt-auth";
import { getSpendLensUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getSpendLensUser();
  if (user) {
    return <SpendLensApp initialDisplayName={user.displayName} />;
  }

  const authenticatedUser = await requireChatGPTUser("/");
  return <SpendLensApp initialDisplayName={authenticatedUser.displayName} />;
}
