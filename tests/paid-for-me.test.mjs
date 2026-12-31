import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { budgetStatus } from "../lib/budget.ts";
import { pastPayers, toTransaction } from "../lib/paid-for-me.ts";
import { coveredAmount, ownAmount } from "../lib/splits.ts";
import { latestStatement } from "../lib/statements.ts";

const dinner = {
  id: "dinner",
  date: "2026-12-10",
  merchant: "Dinner",
  category: "Dining",
  amount: 42.5,
  paidBy: "Sam",
};

test("counts the user's share as settled spending", () => {
  const transaction = toTransaction(dinner);
  assert.equal(ownAmount(transaction), -42.5);
  // Nothing was paid for anyone else.
  assert.equal(coveredAmount(transaction), 0);
  assert.equal(transaction.paidBy, "Sam");

  const status = budgetStatus(
    { amount: 500, fixedExpenses: [] },
    [transaction],
    false,
    "2026-12",
  );
  assert.equal(status.other, 42.5);
  assert.equal(status.left, 457.5);
});

test("stays off accounts and card statements", () => {
  const transaction = toTransaction(dinner);
  assert.equal(transaction.accountId, undefined);
  const card = {
    id: "card",
    type: "credit",
    balance: -100,
  };
  const dates = { closes: 15, due: 5 };
  assert.deepEqual(
    latestStatement(card, [transaction], dates, "2026-12-31"),
    latestStatement(card, [], dates, "2026-12-31"),
  );
});

test("suggests each past payer once, most recent first", () => {
  assert.deepEqual(
    pastPayers([
      { date: "2026-11-01", paidBy: "Sam" },
      { date: "2026-12-05", paidBy: "Alex" },
      { date: "2026-12-09" },
      { date: "2026-12-20", paidBy: "Sam" },
    ]),
    ["Sam", "Alex"],
  );
});

test("keeps these expenses behind the server and tied to their owner", async () => {
  const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const [migration, route] = await Promise.all([
    read("supabase/migrations/20261231010000_paid_for_me.sql"),
    read("app/api/transactions/paid-for-me/route.ts"),
  ]);
  assert.match(migration, /paid_for_me enable row level security/);
  assert.doesNotMatch(migration, /create policy|to (anon|authenticated)/);
  assert.equal(route.match(/await requireApiUser\(\)/g).length, 2);
  // Changing and deleting are both limited to the user's own.
  assert.equal(route.match(/\.eq\("user_id", user\.id\)/g).length, 2);
});
