import { z } from "zod";
import { getDb, listPaidForMe, listTransactions, run } from "@/db";
import { ensureProfile } from "@/db/seed";
import type { Row } from "@/db/types";
import { requireApiUser } from "@/lib/auth";
import { ASK_ENABLED } from "@/lib/features";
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
  if (!ASK_ENABLED) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  try {
    const user = await requireApiUser();
    const body = bodySchema.parse(await request.json());
    await ensureProfile(user);
    const db = getDb();
    const [accountRows, transactionRows, paidForMe, profile] = await Promise.all([
      run(db.from("accounts").select().eq("user_id", user.id).order("id")),
      listTransactions(user.id),
      listPaidForMe(user.id),
      run(
        db.from("profiles").select("ai_enabled").eq("id", user.id).single(),
      ),
    ]);
    const financialData = {
      accounts: accountRows.map(toAccount),
      transactions: [...transactionRows.map(toTransaction), ...paidForMe],
    };

    // The user's AI switch: unless it is on, nothing may reach the model.
    const aiEnabled = profile.ai_enabled === true;
    if (!aiEnabled || !process.env.AI_GATEWAY_API_KEY) {
      return Response.json({
        answer: formatAgentFallback(
          body.question,
          financialData.transactions,
          body.month,
          user.monthStartDay,
        ),
        mode: "deterministic",
      });
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const recent = await run(
      db
        .from("ai_usage")
        .select("id")
        .eq("user_id", user.id)
        .gte("created_at", since)
        .limit(30),
    );
    if (recent.length >= 30) {
      return Response.json(
        { error: "Daily AI question limit reached" },
        { status: 429 },
      );
    }

    const agent = createSpendLensAgent({
      apiKey: process.env.AI_GATEWAY_API_KEY,
      ...financialData,
      startDay: user.monthStartDay,
    });
    const result = await agent.generate({
      prompt: `Selected reporting month: ${body.month}\nUser question: ${body.question}`,
    });
    await run(
      db.from("ai_usage").insert({
        user_id: user.id,
        feature: "ask-spendlens",
        model: SPENDLENS_MODEL,
        input_tokens: result.usage.inputTokens ?? 0,
        output_tokens: result.usage.outputTokens ?? 0,
        status: "succeeded",
      }),
    );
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

function toAccount(account: Row<"accounts">): Account {
  return {
    id: account.id,
    institution: account.institution_name,
    institutionShort: account.institution_short,
    name: account.name,
    mask: account.mask,
    type: account.type as Account["type"],
    balance: account.balance,
    available: account.available ?? undefined,
    currency: account.currency as Account["currency"],
    color: account.color,
    lastSynced: account.last_synced_at ?? "Not yet",
  };
}

function toTransaction(
  transaction: Awaited<ReturnType<typeof listTransactions>>[number],
): Transaction {
  return {
    id: transaction.id,
    accountId: transaction.account_id,
    date: transaction.date,
    merchant: transaction.merchant,
    description: transaction.description,
    category: transaction.category,
    amount: transaction.amount,
    status: transaction.status as Transaction["status"],
    excluded: transaction.excluded,
    split: transaction.split ?? undefined,
    logoText: transaction.logo_text,
    logoColor: transaction.logo_color,
  };
}
