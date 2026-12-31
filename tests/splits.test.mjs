import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { budgetStatus, findFixedExpenses } from "../lib/budget.ts";
import {
  applySplits,
  coveredAmount,
  ownAmount,
  toSplit,
} from "../lib/splits.ts";

const pay = (id, date, merchant, amount, changes = {}) => ({
  id,
  account_id: "visa",
  date,
  merchant,
  description: merchant.toUpperCase(),
  category: "Utilities",
  amount: -amount,
  status: "posted",
  excluded: false,
  transfer: false,
  ...changes,
});
const split = (id, people, always = false) => ({
  transaction_id: id,
  people,
  my_share: null,
  always,
});
const shares = (rows, splits) =>
  Object.fromEntries(
    applySplits(rows, splits).map((row) => [row.id, -ownAmount(row)]),
  );

test("counts only the user's part, to the cent", () => {
  const [wifi, food] = applySplits(
    [
      pay("wifi", "2026-12-03", "Telus", 112),
      pay("food", "2026-12-04", "Costco", 200),
    ],
    [
      split("wifi", 3),
      { transaction_id: "food", people: null, my_share: 45.5, always: false },
    ],
  );
  assert.equal(ownAmount(wifi), -37.33);
  assert.equal(coveredAmount(wifi), 74.67);
  assert.equal(ownAmount(food), -45.5);
  assert.equal(coveredAmount(food), 154.5);
  // The bank's own amount is left alone.
  assert.equal(wifi.amount, -112);
});

test("leaves everything else as it was", () => {
  const rows = [
    pay("wifi", "2026-12-03", "Telus", 112),
    pay("pay", "2026-12-04", "Work", -2000),
    pay("moved", "2026-12-05", "Savings", 300, { excluded: true }),
  ];
  assert.deepEqual(shares(rows, [split("pay", 2), split("moved", 2)]), {
    wifi: 112,
    pay: -2000,
    moved: 300,
  });
});

test("keeps a custom share within the amount", () => {
  assert.equal(toSplit(-20, { share: 25 }).share, 20);
  assert.equal(toSplit(-20, { share: 0 }).share, 0);
});

test("splits a merchant's other payments, even when the price changes", () => {
  const rows = [
    pay("oct", "2026-10-03", "Telus", 100),
    pay("nov", "2026-11-03", "Telus", 112),
    pay("dec", "2026-12-03", "TELUS 8841", 120, { account_id: "chequing" }),
    pay("other", "2026-12-04", "Shaw", 90),
  ];
  assert.deepEqual(shares(rows, [split("nov", 2)]), {
    oct: 100, nov: 56, dec: 120, other: 90,
  });
  assert.deepEqual(shares(rows, [split("nov", 2, true)]), {
    oct: 50, nov: 56, dec: 60, other: 90,
  });
  const dec = applySplits(rows, [split("nov", 2, true)])[2];
  assert.equal(dec.split.from, "nov");
});

test("uses the split in force at the time when roommates change", () => {
  const rows = [
    pay("sep", "2026-09-03", "Telus", 120),
    pay("oct", "2026-10-03", "Telus", 120),
    pay("nov", "2026-11-03", "Telus", 120),
    pay("dec", "2026-12-03", "Telus", 120),
    pay("jan", "2027-01-03", "Telus", 120),
  ];
  assert.deepEqual(
    shares(rows, [split("oct", 2, true), split("nov", 1), split("dec", 3, true)]),
    { sep: 60, oct: 60, nov: 120, dec: 40, jan: 40 },
  );
  // Moving out: it stops from then on, and the past stays split.
  assert.equal(
    shares(rows, [split("oct", 2, true), split("dec", 1, true)]).jan,
    120,
  );
});

test("only repeats a transfer that matches in amount and timing", () => {
  const sent = (id, date, amount) =>
    pay(id, date, "INTERAC E-TRANSFER", amount, { transfer: true });
  assert.deepEqual(
    shares(
      [
        sent("nov", "2026-11-01", 1800),
        sent("dec", "2026-12-01", 1800),
        sent("gift", "2026-12-01", 60),
      ],
      [split("nov", 3, true)],
    ),
    { nov: 600, dec: 600, gift: 60 },
  );
});

test("budgets with the user's part", () => {
  const rows = applySplits(
    [
      pay("oct", "2026-10-03", "Telus", 112),
      pay("nov", "2026-11-03", "Telus", 112),
      pay("dec", "2026-12-03", "Telus", 112),
      pay("food", "2026-12-05", "Costco", 200, { category: "Groceries" }),
    ],
    [split("dec", 3, true), split("food", 4)],
  );
  const [found] = findFixedExpenses(rows, "2026-12-24");
  assert.equal(found.amount, 37.33);

  // It doesn't matter if the budget has the whole bill or their part of it.
  for (const amount of [112, 37.33]) {
    const status = budgetStatus(
      { amount: 1000, fixedExpenses: [{ name: "Wi-Fi", amount, match: "telus" }] },
      rows.filter((row) => row.date >= "2026-12-01"),
      false,
      "2026-12",
    );
    assert.equal(status.fixed, 37.33);
    assert.equal(status.other, 50);
    assert.equal(status.left, 912.67);
  }
});

test("keeps splits behind the server and tied to their owner", async () => {
  const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const [migration, route] = await Promise.all([
    read("supabase/migrations/20261231000000_transaction_splits.sql"),
    read("app/api/transactions/split/route.ts"),
  ]);
  assert.match(migration, /transaction_splits enable row level security/);
  assert.doesNotMatch(migration, /create policy|to (anon|authenticated)/);
  assert.match(route, /requireApiUser/);
  assert.match(route, /\.eq\("user_id", user\.id\)/);
});
