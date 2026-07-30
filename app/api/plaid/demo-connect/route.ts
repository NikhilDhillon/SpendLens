import { z } from "zod";
import { ensureSchema } from "@/db/ensure-schema";
import { getDb } from "@/db";
import { ensureUserSeeded } from "@/db/seed";
import { accounts, plaidItems } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";

const bodySchema = z.object({
  institution: z.enum(["rbc", "scotia"]),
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
    const body = bodySchema.parse(await request.json());
    await ensureSchema();
    await ensureUserSeeded(user);
    const institution = sandboxInstitutions[body.institution];
    const itemId = `${user.id}:item-demo-${body.institution}`;
    const accountId = `${user.id}:acc-${body.institution}-chequing`;
    const now = new Date().toISOString();
    const db = getDb();

    await db
      .insert(plaidItems)
      .values({
        id: itemId,
        userId: user.id,
        plaidItemId: `item-demo-${body.institution}`,
        institutionId: institution.institutionId,
        institutionName: institution.institutionName,
        institutionShort: institution.institutionShort,
        status: "healthy",
        lastSyncedAt: now,
      })
      .onConflictDoUpdate({
        target: plaidItems.id,
        set: { status: "healthy", lastSyncedAt: now, updatedAt: now },
      });

    await db
      .insert(accounts)
      .values({
        id: accountId,
        userId: user.id,
        plaidItemId: itemId,
        plaidAccountId: accountId,
        institutionName: institution.institutionName,
        institutionShort: institution.institutionShort,
        name: institution.accountName,
        mask: institution.mask,
        type: "chequing",
        balance: institution.balance,
        available: institution.available,
        currency: "CAD",
        color: institution.color,
        lastSyncedAt: now,
      })
      .onConflictDoUpdate({
        target: accounts.id,
        set: {
          balance: institution.balance,
          available: institution.available,
          active: true,
          lastSyncedAt: now,
          updatedAt: now,
        },
      });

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
