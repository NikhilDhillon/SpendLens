import assert from "node:assert/strict";
import test from "node:test";
import {
  budgetStatus,
  findFixedExpenses,
  newFixedExpenses,
  togglePaid,
} from "../lib/budget.ts";

const spend = (date, merchant, amount, changes = {}) => ({
  date,
  merchant,
  description: merchant.toUpperCase(),
  category: "Shopping",
  amount: -amount,
  status: "posted",
  excluded: false,
  transfer: false,
  ...changes,
});
const transfer = (date, amount, changes = {}) =>
  spend(date, "INTERAC E-TRANSFER", amount, {
    category: "Housing",
    transfer: true,
    ...changes,
  });
const rent = { name: "Rent", amount: 900, match: "interac e-transfer" };
const phone = { name: "Phone", amount: 50 };
const today = "2026-12-24";

test("sets fixed expenses aside until they are paid", () => {
  const budget = { amount: 2000, fixedExpenses: [rent, phone] };
  const before = budgetStatus(budget, [spend("2026-12-03", "Market", 100)], false, "2026-12");
  assert.equal(before.fixed, 950);
  assert.equal(before.other, 100);
  assert.equal(before.left, 950);

  // Paying one of them doesn't change what is left.
  const after = budgetStatus(
    budget,
    [spend("2026-12-03", "Market", 100), transfer("2026-12-01", 900)],
    false,
    "2026-12",
  );
  assert.equal(after.left, 950);
  assert.deepEqual(after.expenses[0].paid, { date: "2026-12-01", amount: 900 });
  assert.equal(after.expenses[1].paid, undefined);
});

test("shows how far over budget a month went", () => {
  const status = budgetStatus(
    { amount: 1000, fixedExpenses: [rent] },
    [transfer("2026-12-01", 900), spend("2026-12-03", "Market", 150.25)],
    false,
    "2026-12",
  );
  assert.equal(status.left, -50.25);
});

test("uses what a bill really cost", () => {
  const hydro = { name: "Hydro", amount: 80, match: "city hydro" };
  const status = budgetStatus(
    { amount: 500, fixedExpenses: [hydro] },
    [spend("2026-12-03", "City Hydro", 95)],
    false,
    "2026-12",
  );
  assert.equal(status.fixed, 95);
  assert.equal(status.other, 0);
  assert.equal(status.left, 405);
});

test("only counts what was paid once the month is over", () => {
  const status = budgetStatus({ amount: 2000, fixedExpenses: [rent] }, [], true, "2026-12");
  assert.equal(status.fixed, 0);
  assert.equal(status.left, 2000);
});

test("doesn't mistake another transfer for rent", () => {
  const status = budgetStatus(
    { amount: 2000, fixedExpenses: [rent] },
    [transfer("2026-12-05", 600), transfer("2026-12-06", 905)],
    false,
    "2026-12",
  );
  assert.equal(status.expenses[0].paid.amount, 905);
  assert.equal(status.other, 600);
});

test("uses each payment for one fixed expense only", () => {
  const status = budgetStatus(
    { amount: 100, fixedExpenses: [{ name: "A", amount: 10 }, { name: "B", amount: 10 }] },
    [spend("2026-12-05", "Apps", 10)],
    false,
    "2026-12",
  );
  assert.equal(status.expenses.filter(({ paid }) => paid).length, 1);
  assert.equal(status.fixed, 20);
});

test("prefers a bill over a purchase that cost the same", () => {
  const status = budgetStatus(
    { amount: 100, fixedExpenses: [{ name: "Photo app", amount: 3.35 }] },
    [
      spend("2026-12-22", "Corner Store", 3.35),
      spend("2026-12-15", "App Shop", 3.35, { category: "Subscriptions" }),
    ],
    false,
    "2026-12",
  );
  assert.equal(status.expenses[0].paid.date, "2026-12-15");
  assert.equal(status.other, 3.35);
});

test("recognises added expenses by name or exact amount", () => {
  const paid = (item) =>
    budgetStatus({ amount: 100, fixedExpenses: [phone] }, [item], false, "2026-12")
      .expenses[0].paid !== undefined;
  assert.ok(paid(spend("2026-12-05", "Maple Phone Co", 56)));
  assert.ok(paid(spend("2026-12-05", "Maple Mobile", 50)));
  assert.ok(!paid(spend("2026-12-05", "Maple Mobile", 51)));
  assert.ok(!paid(spend("2026-12-05", "Market", 50, { category: "Groceries" })));
  assert.ok(!paid(spend("2026-12-05", "Phone", 50, { status: "pending" })));
  assert.ok(!paid(spend("2026-12-05", "Phone", 50, { excluded: true })));
});

test("counts an expense marked as paid, in that month only", () => {
  const budget = togglePaid(
    { amount: 2000, fixedExpenses: [phone, rent] },
    1,
    "2026-12",
  );
  const [first, marked] = budgetStatus(budget, [], false, "2026-12").expenses;
  assert.equal(first.paid, undefined);
  assert.deepEqual(marked.paid, { amount: 900 });
  // It still counts once the month is over, unlike one that was never paid.
  assert.equal(budgetStatus(budget, [], true, "2026-12").fixed, 900);
  assert.equal(budgetStatus(budget, [], true, "2026-11").fixed, 0);

  const undone = togglePaid(budget, 1, "2026-12");
  assert.equal(budgetStatus(undone, [], true, "2026-12").fixed, 0);
});

test("uses the real payment once it shows up for a marked expense", () => {
  const status = budgetStatus(
    togglePaid({ amount: 2000, fixedExpenses: [rent] }, 0, "2026-12"),
    [transfer("2026-12-02", 910)],
    false,
    "2026-12",
  );
  assert.deepEqual(status.expenses[0].paid, { date: "2026-12-02", amount: 910 });
  assert.equal(status.fixed, 910);
  assert.equal(status.other, 0);
});

test("finds monthly payments, but not everyday shopping", () => {
  const months = ["2026-10", "2026-11", "2026-12"];
  const found = findFixedExpenses(
    [
      transfer("2026-10-01", 900),
      transfer("2026-10-31", 900),
      transfer("2026-12-01", 900),
      transfer("2026-11-20", 40, { category: "Misc" }),
      ...months.map((month) => spend(`${month}-04`, "Streamly", 12.99)),
      ...months.map((month) => spend(`${month}-04`, "App Shop", 3)),
      ...months.map((month) => spend(`${month}-18`, "App Shop", 15)),
      ...months.map((month, index) =>
        spend(`${month}-08`, "City Hydro", 70 + index * 20, { category: "Utilities" }),
      ),
      ...months.map((month, index) => spend(`${month}-09`, "Shoes", 70 + index * 40)),
      ...months.flatMap((month) =>
        ["02", "09", "16"].map((day) => spend(`${month}-${day}`, "Market", 60)),
      ),
      ...months.map((month) => spend(`${month}-06`, "Corner Store", 30, { category: "Groceries" })),
      // Cancelled in the autumn.
      ...["2026-07", "2026-08", "2026-09"].map((month) => spend(`${month}-04`, "Old Gym", 45)),
    ],
    today,
  );
  assert.deepEqual(
    found.map(({ name, amount }) => [name, amount]),
    [["Housing", 900], ["City Hydro", 110], ["App Shop", 15], ["Streamly", 12.99], ["App Shop", 3]],
  );
  assert.equal(found[0].match, "interac e-transfer");
});

test("only suggests what isn't in the list yet", () => {
  const found = [rent, { name: "Streamly", amount: 13, match: "streamly" }];
  const renamed = [{ name: "My rent", amount: 930, match: rent.match }];
  assert.deepEqual(newFixedExpenses(found, renamed), [found[1]]);
});
