import assert from "node:assert/strict";
import test from "node:test";
import {
  inMonth,
  inMonthOfYear,
  monthLabel,
  monthName,
  monthOf,
  monthRange,
  monthShortName,
  ordinal,
  previousMonth,
  toStartDay,
} from "../lib/months.ts";

test("keeps calendar months when they start on the 1st", () => {
  assert.equal(monthOf("2026-12-01", 1), "2026-12");
  assert.equal(monthOf("2026-12-31", 1), "2026-12");
  assert.deepEqual(monthRange("2026-02", 1), {
    start: "2026-02-01",
    end: "2026-02-28",
  });
  assert.equal(monthLabel("2026-12", 1), "December 2026");
  assert.equal(monthShortName("2026-12", 1), "Dec");
  assert.equal(inMonth("2026-12", 1), "in December");
});

test("runs from the 11th to the 10th of the next month", () => {
  assert.equal(monthOf("2026-12-10", 11), "2026-11");
  assert.equal(monthOf("2026-12-11", 11), "2026-12");
  assert.equal(monthOf("2027-01-10", 11), "2026-12");
  assert.equal(monthOf("2027-01-11", 11), "2027-01");
  assert.deepEqual(monthRange("2026-12", 11), {
    start: "2026-12-11",
    end: "2027-01-10",
  });
  assert.equal(previousMonth("2027-01"), "2026-12");
});

test("puts every date in exactly one month, for every start day", () => {
  for (let startDay = 1; startDay <= 28; startDay += 1) {
    const day = new Date("2027-12-01T12:00:00Z");
    // Includes February in a leap year.
    for (let count = 0; count < 120; count += 1) {
      const date = day.toISOString().slice(0, 10);
      const { start, end } = monthRange(monthOf(date, startDay), startDay);
      assert.ok(start <= date && date <= end, `${date} with ${startDay}`);
      day.setUTCDate(day.getUTCDate() + 1);
    }
  }
});

test("names a custom month by its dates", () => {
  assert.equal(monthName("2026-12", 11), "Dec 11 – Jan 10");
  assert.equal(monthLabel("2026-12", 11), "Dec 11, 2026 – Jan 10, 2027");
  assert.equal(monthShortName("2026-12", 11), "Dec 11");
  assert.equal(inMonth("2026-12", 11), "from Dec 11 to Jan 10");
  assert.equal(
    inMonthOfYear("2026-12", 11),
    "from Dec 11, 2026 to Jan 10, 2027",
  );
});

test("falls back to the 1st when the saved day can't be used", () => {
  assert.equal(toStartDay(11), 11);
  for (const value of [undefined, null, "11", 0, 29, 1.5]) {
    assert.equal(toStartDay(value), 1);
  }
});

test("writes days as 1st, 2nd, 3rd and 11th", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map(ordinal), [
    "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "28th",
  ]);
});
