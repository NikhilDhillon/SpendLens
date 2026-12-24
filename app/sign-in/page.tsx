import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/app/auth-form";
import { missingSupabaseSettings } from "@/db";
import { getSpendLensUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ link?: string }>;
}) {
  const missing = missingSupabaseSettings();
  if (missing.length > 0) {
    return (
      <AuthForm
        mode="sign-in"
        problem={`SpendLens isn't connected to Supabase yet. Set ${missing.join(" and ")}, then restart.`}
      />
    );
  }
  if (await getSpendLensUser()) redirect("/");
  const { link } = await searchParams;
  return (
    <AuthForm
      mode="sign-in"
      problem={
        link === "expired"
          ? "That email link has expired or was already used. Sign in, or ask for a new one."
          : null
      }
    />
  );
}
