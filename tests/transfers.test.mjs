import assert from "node:assert/strict";
import test from "node:test";
import { applyTransferChoices } from "../lib/transfers.ts";

const rent = (id, date, changes = {}) => ({
  id,
  account_id: "chequing",
  date,
  description: "WITHDRAWAL FREE INTERAC E-TRANSFER",
  category: "Transfer",
  amount: -978,
  excluded: true,
  ...changes,
});
const choose = (id, selected, changes = {}) => ({
  transaction_id: id,
  original_category: "Transfer",
  selected_category: selected,
  updated_at: "2026-12-24T00:00:00Z",
  ...changes,
});
const counted = (rows, choices) =>
  applyTransferChoices(rows, choices)
    .filter((row) => !row.excluded)
    .map((row) => row.id);

test("leaves transfers out until one is given a category", () => {
  assert.deepEqual(counted([rent("dec", "2026-12-01")], []), []);
});

test("counts the same transfer in past and future months", () => {
  const rows = [
    rent("aug", "2026-08-31"),
    rent("oct", "2026-10-01"),
    rent("nov", "2026-10-31"),
    // Still marked as excluded in the database from when it was imported.
    rent("dec", "2026-12-01", { category: "Housing" }),
    rent("jan", "2027-01-04"),
    rent("feb", "2027-01-30"),
  ];
  const result = applyTransferChoices(rows, [choose("dec", "Housing")]);
  assert.ok(result.every((row) => !row.excluded && row.category === "Housing"));
  assert.ok(result.every((row) => row.transfer));
  assert.equal(result.find((row) => row.id === "dec").counted_from, null);
  assert.equal(result.find((row) => row.id === "jan").counted_from, "dec");
});

test("ignores reference numbers in the statement text", () => {
  const rows = [
    rent("dec", "2026-12-01", { description: "E-TRANSFER 8841 C1Axy9" }),
    rent("jan", "2027-01-01", { description: "E-Transfer  9920 C1Bzz2" }),
  ];
  assert.deepEqual(counted(rows, [choose("dec", "Housing")]), ["dec", "jan"]);
});

test("does not count transfers that only look alike", () => {
  const rows = [
    rent("dec", "2026-12-01"),
    rent("amount", "2027-01-01", { amount: -1000 }),
    rent("received", "2027-01-01", { amount: 978 }),
    rent("mid-month", "2027-01-15"),
    rent("same-month", "2026-12-03"),
    rent("account", "2027-01-01", { account_id: "savings" }),
    rent("wording", "2027-01-01", { description: "TRANSFER TO SAVINGS" }),
  ];
  assert.deepEqual(counted(rows, [choose("dec", "Housing")]), ["dec"]);
});

test("keeps a choice made for one month, and undoes the rest", () => {
  const rows = [
    rent("nov", "2026-11-01"),
    rent("dec", "2026-12-01"),
    rent("jan", "2027-01-01"),
  ];
  assert.deepEqual(
    counted(rows, [choose("dec", "Housing"), choose("jan", "Transfer")]),
    ["nov", "dec"],
  );
  assert.deepEqual(counted(rows, [choose("dec", "Transfer")]), []);
});

test("uses the latest choice when there are several", () => {
  const rows = [
    rent("oct", "2026-10-01"),
    rent("nov", "2026-11-01"),
    rent("dec", "2026-12-01"),
  ];
  const [oct] = applyTransferChoices(rows, [
    choose("nov", "Misc", { updated_at: "2026-11-02T00:00:00Z" }),
    choose("dec", "Housing"),
  ]);
  assert.equal(oct.category, "Housing");
});

test("leaves ordinary purchases alone", () => {
  const coffee = rent("coffee", "2026-11-01", {
    category: "Dining",
    excluded: false,
  });
  const [same] = applyTransferChoices(
    [coffee, rent("dec", "2026-12-01")],
    [choose("dec", "Housing")],
  );
  assert.equal(same.category, "Dining");
  assert.equal(same.transfer, false);
});
