import { test } from "node:test";
import assert from "node:assert/strict";
import { sharedSalesFor } from "../../lib/tracker/sharedSales";

const lives = [{ id: "l1", title: "Old", liveDate: "2026-11-01" }, { id: "l2", title: "New", liveDate: "2026-11-20" }];
const sales = [
  { id: "a", customerId: "c1", liveId: "l1", cardName: "A card", amount: 100, ownerTag: "A" },
  { id: "b", customerId: "c2", liveId: "l2", cardName: "B card", amount: 50, ownerTag: "S" },
  { id: "c", customerId: "c1", liveId: "l2", cardName: "C card", amount: 80, ownerTag: "A" },
  { id: "d", customerId: "c1", liveId: "l2", cardName: "No owner", amount: 10, ownerTag: null },
];
const paid: Record<string, number> = { a: 100, c: 30 };
const view = sharedSalesFor("A", sales, lives, (id) => `Cust ${id}`, (id) => paid[id] ?? 0);

test("a linked owner sees only their own cards, never other owners' or untagged ones", () => {
  const names = view.flatMap((l) => l.rows.map((r) => r.cardName));
  assert.deepEqual(names.sort(), ["A card", "C card"]);
});
test("newest live first, with paid status and totals", () => {
  assert.deepEqual(view.map((l) => l.title), ["New", "Old"]);
  assert.equal(view[0].rows[0].status, "PARTIAL");
  assert.equal(view[0].total, 80);
  assert.equal(view[0].paid, 30);
  assert.equal(view[1].rows[0].status, "PAID");
});
test("a live where they have no cards is left out", () => {
  assert.equal(sharedSalesFor("S", sales, lives, () => "x", () => 0).length, 1);
});

test("the fee is charged on a linked owner's cards only when that owner has consignment", () => {
  const without = sharedSalesFor("A", sales, lives, () => "x", () => 0);
  assert.equal(without.reduce((n, l) => n + l.fee, 0), 0);
  const withFee = sharedSalesFor("A", sales, lives, () => "x", () => 0, true);
  assert.equal(withFee.reduce((n, l) => n + l.fee, 0), 30 + 10); // a 100 card (30) and an 80 card (10)
});
