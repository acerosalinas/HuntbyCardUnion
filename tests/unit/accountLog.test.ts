import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAccountLog } from "../../lib/tracker/accountLog";

const lives = [{ id: "l1", title: "Live 1", liveDate: "2026-11-27" }, { id: "l2", title: "Live 2", liveDate: "2026-12-10" }];
const sales = [
  { id: "a", liveId: "l1", cardName: "Haunter", amount: 370, createdAt: "2026-11-27T01:00:00Z" },
  { id: "b", liveId: "l2", cardName: "Nidoran", amount: 70, createdAt: "2026-12-10T01:00:00Z" },
];
const pay = (id: string, paidOn: string, createdAt: string, amount: number, saleId: string | null) => ({ id, amount, purpose: "CARDS" as const, method: "GCASH", paidOn, createdAt, note: null, allocations: saleId ? [{ saleId, amount }] : [] });

test("lines run in date order with a running balance", () => {
  const log = buildAccountLog({ sales, lives, payments: [pay("p1", "2026-12-01", "2026-12-01T00:00:00Z", 370, "a")] });
  assert.deepEqual(log.map((e) => [e.kind, e.balance]), [["CARD", 370], ["PAYMENT", 0], ["CARD", 70]]);
  assert.equal(log.every((e) => e.doublePaid === null), true);
});

test("the same money recorded twice is flagged on the later entry, and the credit shows", () => {
  const log = buildAccountLog({ sales, lives, payments: [pay("hand", "2026-12-10", "2026-12-09T16:00:00Z", 370, "a"), pay("proof", "2026-12-10", "2026-12-09T22:00:00Z", 370, "a")] });
  const byId = Object.fromEntries(log.map((e) => [e.id, e]));
  assert.equal(byId.hand.doublePaid, null);
  assert.deepEqual(byId.proof.doublePaid, { extra: 370, cards: ["Haunter"] });
  assert.equal(log[log.length - 1].balance, -300);
});

test("paying one card in parts is not a double payment", () => {
  const log = buildAccountLog({ sales, lives, payments: [pay("x", "2026-11-28", "1", 200, "a"), pay("y", "2026-11-29", "2", 170, "a")] });
  assert.equal(log.some((e) => e.doublePaid), false);
});

test("shipping payments are listed but never change the card balance", () => {
  const log = buildAccountLog({ sales, lives, payments: [{ ...pay("s", "2026-12-11", "3", 94, null), purpose: "SHIPPING" as const }] });
  assert.equal(log[log.length - 1].balance, 440);
});
