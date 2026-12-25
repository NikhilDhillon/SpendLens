import assert from "node:assert/strict";
import test from "node:test";
import {
  latestStatement,
  suggestClosingDay,
  toCardDates,
} from "../lib/statements.ts";

const dates = { closes: 10, due: 1 };
const item = (date, amount, changes = {}) => ({
  accountId: "card",
  date,
  amount,
  status: "posted",
  description: "MARKET",
  ...changes,
});
const payment = (date, amount) =>
  item(date, amount, { description: "PAYMENT RECEIVED - THANK YOU" });
const statement = (balance, transactions, today = "2026-12-24") =>
  latestStatement({ id: "card", balance }, transactions, dates, today);

test("works back from today's balance to the statement balance", () => {
  const result = statement(-250, [
    item("2026-12-10", -200),
    item("2026-12-11", -50),
    item("2026-12-20", -30, { status: "pending" }),
    item("2026-12-20", -70, { accountId: "other" }),
  ]);
  assert.deepEqual(result, {
    closedOn: "2026-12-10",
    dueOn: "2027-01-01",
    daysLeft: 8,
    nextCloseOn: "2027-01-10",
    balance: 200,
    left: 200,
  });
});

test("takes off payments, but not refunds", () => {
  const partly = statement(-140, [
    item("2026-12-01", -200),
    payment("2026-12-15", 50),
    item("2026-12-16", 10),
  ]);
  assert.equal(partly.balance, 200);
  assert.equal(partly.left, 150);

  const paid = statement(-25, [
    item("2026-12-01", -200),
    payment("2026-12-15", 200),
    item("2026-12-16", -25),
  ]);
  assert.equal(paid.balance, 200);
  assert.equal(paid.left, 0);
});

test("owes nothing when the card was in credit", () => {
  const result = statement(20, []);
  assert.equal(result.balance, 0);
  assert.equal(result.left, 0);
});

test("moves to the new statement the day after it closes", () => {
  assert.equal(statement(0, [], "2027-01-10").closedOn, "2026-12-10");
  assert.equal(statement(0, [], "2027-01-10").daysLeft, -9);
  assert.equal(statement(0, [], "2027-01-11").closedOn, "2027-01-10");
  assert.equal(statement(0, [], "2027-01-11").dueOn, "2027-02-01");
});

test("puts the due date far enough after closing, in short months too", () => {
  const due = (closes, day, today) =>
    latestStatement({ id: "card", balance: 0 }, [], { closes, due: day }, today)
      .dueOn;
  assert.equal(due(10, 1, "2027-02-20"), "2027-03-01");
  assert.equal(due(10, 31, "2026-12-24"), "2026-12-31");
  assert.equal(due(28, 20, "2026-12-24"), "2026-12-20");
  assert.equal(due(10, 12, "2026-12-24"), "2027-01-12");
  assert.equal(due(31, 25, "2027-03-05"), "2027-03-25");
});

test("finds the closing day from bills paid in full", () => {
  const history = [];
  for (const month of ["08", "09", "10", "11"]) {
    const extra = Number(month);
    history.push(
      item(`2026-${month}-05`, -100 - extra),
      item(`2026-${month}-09`, -20),
      item(`2026-${month}-10`, -7),
      item(`2026-${month}-11`, -3),
      item(`2026-${month}-12`, -4),
    );
    if (month === "08") history.push(payment("2026-08-15", 135));
    else history.push(payment(`2026-${month}-15`, 134 + extra));
  }
  const balance = history.reduce((total, { amount }) => total + amount, 0);
  assert.equal(
    suggestClosingDay({ id: "card", balance }, history, "2026-11-28"),
    10,
  );
});

test("doesn't guess a closing day without enough to go on", () => {
  assert.equal(
    suggestClosingDay({ id: "card", balance: 0 }, [], "2026-12-24"),
    undefined,
  );
  // One purchase a month, so many closing days fit equally well.
  const history = ["09", "10", "11"].flatMap((month) => [
    item(`2026-${month}-02`, -50),
    payment(`2026-${month}-25`, 50),
  ]);
  assert.equal(
    suggestClosingDay({ id: "card", balance: 0 }, history, "2026-12-24"),
    undefined,
  );
});

test("ignores saved dates that can't be used", () => {
  assert.deepEqual(toCardDates({ closes: 10, due: 1 }), dates);
  for (const value of [null, 10, {}, { closes: 0, due: 1 }, { closes: 1, due: 32 }]) {
    assert.equal(toCardDates(value), undefined);
  }
});
