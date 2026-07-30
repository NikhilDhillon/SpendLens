import { env } from "cloudflare:workers";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureSchema } from "@/db/ensure-schema";
import { getDb } from "@/db";
import { ensureUserSeeded } from "@/db/seed";
import { accounts, aiUsage, transactions } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import {
  createSpendLensAgent,
  formatAgentFallback,
  SPENDLENS_MODEL,
} from "@/lib/spendlens-agent";
import type { Account, Transaction } from "@/lib/types";

const bodySchema = z.object({
  question: z.string().trim().min(2).max(500),
  month: z.string().regex(/^\d{4}-\d{2}$/),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const body = bodySchema.parse(await request.json());
    await ensureSchema();
    await ensureUserSeeded(user);
    const db = getDb();
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const usage = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM ai_usage WHERE user_id = ? AND created_at >= ?",
    )
      .bind(user.id, since)
      .first<{ count: number }>();
    if ((usage?.count ?? 0) >= 30) {
      return Response.json(
        { error: "Daily AI question limit reached" },
        { status: 429 },
      );
    }

    const [accountRows, transactionRows] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, user.id)),
      db
        .select()
        .from(transactions)
        .where(eq(transactions.userId, user.id))
        .orderBy(desc(transactions.date)),
    ]);
    const financialData = {
      accounts: accountRows.map(toAccount),
      transactions: transactionRows.map(toTransaction),
    };

    if (!env.AI_GATEWAY_API_KEY) {
      return Response.json({
        answer: formatAgentFallback(
          body.question,
          financialData.transactions,
          body.month,
        ),
        mode: "deterministic",
      });
    }

    const agent = createSpendLensAgent({
      apiKey: env.AI_GATEWAY_API_KEY,
      ...financialData,
    });
    const result = await agent.generate({
      prompt: `Selected reporting month: ${body.month}\nUser question: ${body.question}`,
    });
    await db.insert(aiUsage).values({
      id: crypto.randomUUID(),
      userId: user.id,
      feature: "ask-spendlens",
      model: SPENDLENS_MODEL,
      inputTokens: result.usage.inputTokens ?? 0,
      outputTokens: result.usage.outputTokens ?? 0,
      status: "succeeded",
    });
    return Response.json({ answer: result.text, mode: "ai" });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Enter a valid financial question" }, { status: 400 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to answer" },
      { status: 500 },
    );
  }
}

function toAccount(account: typeof accounts.$inferSelect): Account {
  return {
    id: account.id,
    institution: account.institutionName,
    institutionShort: account.institutionShort,
    name: account.name,
    mask: account.mask,
    type: account.type as Account["type"],
    balance: account.balance,
    available: account.available ?? undefined,
    currency: account.currency as Account["currency"],
    color: account.color,
    lastSynced: account.lastSyncedAt ?? "Not yet",
  };
}

function toTransaction(
  transaction: typeof transactions.$inferSelect,
): Transaction {
  return {
    id: transaction.id,
    accountId: transaction.accountId,
    date: transaction.date,
    merchant: transaction.merchant,
    description: transaction.description,
    category: transaction.category,
    amount: transaction.amount,
    status: transaction.status as Transaction["status"],
    excluded: transaction.excluded,
    logoText: transaction.logoText,
    logoColor: transaction.logoColor,
  };
}
