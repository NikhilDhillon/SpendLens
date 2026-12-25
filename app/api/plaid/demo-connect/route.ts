import { z } from "zod";
import { getDb, run } from "@/db";
import { addSampleData, ensureProfile } from "@/db/seed";
import { requireApiUser } from "@/lib/auth";
import { usesRealBanks } from "@/lib/bank-mode";

const bodySchema = z.object({
  institution: z.enum(["sample", "rbc", "scotia"]),
});

const sandboxInstitutions = {
  rbc: {
    institutionId: "ins_39",
    institutionName: "RBC Royal Bank",
    institutionShort: "RBC",
    color: "#1d55a5",
    accountName: "Day to Day Banking",
    mask: "7712",
    balance: 1840.6,
    available: 1640.6,
  },
  scotia: {
    institutionId: "ins_47",
    institutionName: "Scotiabank",
    institutionShort: "S",
    color: "#d94c45",
    accountName: "Preferred Package",
    mask: "6149",
    balance: 2365.14,
    available: 2165.14,
  },
} as const;

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    if (usesRealBanks()) {
      return Response.json(
        { error: "Simulated banks are off while real banks are in use" },
        { status: 403 },
      );
    }
    const body = bodySchema.parse(await request.json());
    await ensureProfile(user);
    if (body.institution === "sample") {
      await addSampleData(user);
      return Response.json({ connected: true });
    }
    const institution = sandboxInstitutions[body.institution];
    const itemId = `${user.id}:item-demo-${body.institution}`;
    const accountId = `${user.id}:acc-${body.institution}-chequing`;
    const now = new Date().toISOString();
    const db = getDb();

    await run(
      db.from("plaid_items").upsert({
        id: itemId,
        user_id: user.id,
        plaid_item_id: `item-demo-${body.institution}`,
        institution_id: institution.institutionId,
        institution_name: institution.institutionName,
        institution_short: institution.institutionShort,
        status: "healthy",
        last_synced_at: now,
        updated_at: now,
      }),
    );
    await run(
      db.from("accounts").upsert({
        id: accountId,
        user_id: user.id,
        plaid_item_id: itemId,
        plaid_account_id: accountId,
        institution_name: institution.institutionName,
        institution_short: institution.institutionShort,
        name: institution.accountName,
        mask: institution.mask,
        type: "chequing",
        balance: institution.balance,
        available: institution.available,
        currency: "CAD",
        color: institution.color,
        active: true,
        last_synced_at: now,
        updated_at: now,
      }),
    );

    return Response.json({ connected: true, accountId });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid Sandbox institution" }, { status: 400 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to connect" },
      { status: 500 },
    );
  }
}
