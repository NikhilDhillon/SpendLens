import {
  ToolLoopAgent,
  createGateway,
  isStepCount,
  tool,
} from "ai";
import { z } from "zod";
import {
  calculateMonthlySummary,
  categoryBreakdown,
  formatCurrency,
  totalNetWorth,
  transactionsForMonth,
} from "@/lib/finance";
import { monthOf } from "@/lib/months";
import { ownAmount } from "@/lib/splits";
import type { Account, Transaction } from "@/lib/types";

export const SPENDLENS_MODEL = "openai/gpt-5.6-terra";

export function createSpendLensAgent(input: {
  apiKey: string;
  accounts: Account[];
  transactions: Transaction[];
  startDay: number;
}) {
  const gateway = createGateway({ apiKey: input.apiKey });
  const monthSchema = z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .describe(
        input.startDay === 1
          ? "Calendar month in YYYY-MM format"
          : `Month in YYYY-MM format. Months start on day ${input.startDay}, so each runs into the next calendar month.`,
      ),
  });

  return new ToolLoopAgent({
    model: gateway(SPENDLENS_MODEL),
    instructions: [
      "You are SpendLens AI, a read-only personal finance assistant.",
      "Answer only from tool results and cite the relevant amounts in your answer.",
      "Never claim to move money, change data, or provide tax, legal, lending, or investment advice.",
      "Be concise, clear, and state when the available data cannot support a conclusion.",
      "Plaid credentials and full account numbers are never available to you.",
    ].join(" "),
    stopWhen: isStepCount(4),
    tools: {
      getMonthlySummary: tool({
        description:
          "Calculate settled income, spending, net cash flow, and month-over-month change. Spending is only the user's part of shared expenses; covered is what they paid for others.",
        inputSchema: monthSchema,
        execute: async ({ month }) =>
          calculateMonthlySummary(input.transactions, month, input.startDay),
      }),
      getCategoryBreakdown: tool({
        description: "List spending totals by category for a month.",
        inputSchema: monthSchema,
        execute: async ({ month }) =>
          categoryBreakdown(input.transactions, month, input.startDay).map(
            ({ category, amount }) => ({ category, amount }),
          ),
      }),
      getTopMerchants: tool({
        description: "Find the merchants with the most spending in a month.",
        inputSchema: monthSchema.extend({
          limit: z.number().int().min(1).max(10).default(5),
        }),
        execute: async ({ month, limit }) => {
          const totals = new Map<string, number>();
          for (const transaction of transactionsForMonth(
            input.transactions,
            month,
            input.startDay,
          )) {
            if (
              transaction.amount >= 0 ||
              transaction.excluded ||
              transaction.status === "pending"
            ) {
              continue;
            }
            totals.set(
              transaction.merchant,
              (totals.get(transaction.merchant) ?? 0) -
                ownAmount(transaction),
            );
          }
          return [...totals.entries()]
            .map(([merchant, amount]) => ({ merchant, amount }))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, limit);
        },
      }),
      findTransactions: tool({
        description:
          "Search the user's transactions by merchant or statement description. For an expense shared with others, ownAmount is the user's part. paidBy is who paid, when it wasn't the user.",
        inputSchema: z.object({
          query: z.string().min(1).max(80),
          month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
        }),
        execute: async ({ query, month }) =>
          input.transactions
            .filter(
              (transaction) =>
                (!month ||
                  monthOf(transaction.date, input.startDay) === month) &&
                `${transaction.merchant} ${transaction.description}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
            )
            .slice(0, 20)
            .map((transaction) => ({
              date: transaction.date,
              merchant: transaction.merchant,
              category: transaction.category,
              amount: transaction.amount,
              ownAmount: ownAmount(transaction),
              paidBy: transaction.paidBy,
              status: transaction.status,
            })),
      }),
      getAccountSummary: tool({
        description:
          "Summarize connected account balances without exposing full identifiers.",
        inputSchema: z.object({}),
        execute: async () => ({
          totalBalance: totalNetWorth(input.accounts),
          accounts: input.accounts.map((account) => ({
            institution: account.institution,
            name: account.name,
            type: account.type,
            balance: account.balance,
            currency: account.currency,
            maskedAccount: `••${account.mask}`,
          })),
        }),
      }),
    },
  });
}

export function formatAgentFallback(
  question: string,
  transactions: Transaction[],
  month: string,
  startDay: number,
) {
  const normalized = question.toLowerCase();
  const summary = calculateMonthlySummary(transactions, month, startDay);
  const categories = categoryBreakdown(transactions, month, startDay);
  if (/category|most|spend/i.test(normalized) && categories[0]) {
    return `${categories[0].category} was your largest spending category at ${formatCurrency(categories[0].amount)}. Total settled spending was ${formatCurrency(summary.spending)}.`;
  }
  if (/income|cash flow|net/i.test(normalized)) {
    return `You received ${formatCurrency(summary.income)} and spent ${formatCurrency(summary.spending)}, leaving net cash flow of ${formatCurrency(summary.net)}.`;
  }
  return `Your settled spending was ${formatCurrency(summary.spending)} and your income was ${formatCurrency(summary.income)}. Ask about a category, merchant, or cash flow for a more specific answer.`;
}
