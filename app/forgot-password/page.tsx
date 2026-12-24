import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/app/auth-form";
import { missingSupabaseSettings } from "@/db";
import { getSpendLensUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reset password" };

export default async function Page() {
  if (missingSupabaseSettings().length > 0) redirect("/sign-in");
  if (await getSpendLensUser()) redirect("/");
  return <AuthForm mode="forgot-password" />;
}
