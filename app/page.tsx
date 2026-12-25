import { redirect } from "next/navigation";
import { SpendLensApp } from "./spendlens-app";
import { missingSupabaseSettings } from "@/db";
import { getSpendLensUser } from "@/lib/auth";
import { usesRealBanks } from "@/lib/bank-mode";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (missingSupabaseSettings().length > 0) redirect("/sign-in");
  const user = await getSpendLensUser();
  if (!user) redirect("/sign-in");
  return (
    <SpendLensApp
      initialDisplayName={user.displayName}
      email={user.email}
      realBanks={usesRealBanks()}
      today={new Date().toISOString().slice(0, 10)}
      initialMonthStartDay={user.monthStartDay}
    />
  );
}
