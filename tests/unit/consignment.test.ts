import { test } from "node:test";
import assert from "node:assert/strict";
import { consignmentFee, liveFooter } from "../../lib/tracker/consignment";

test("fee tiers: under 100 = 10, up to 300 = 30, up to 500 = 50, above = 10%", () => {
  assert.deepEqual([50, 99.99, 100, 300, 300.01, 500, 501, 1000].map(consignmentFee), [10, 10, 30, 30, 50, 50, 50.1, 100]);
  assert.equal(consignmentFee(0), 0);
});
test("footer: total, paid, unpaid and the fee per card; an overpaid card never counts above its price", () => {
  const f = liveFooter([{ amount: 80, paid: 80, consignment: true }, { amount: 250, paid: 100, consignment: true }, { amount: 700, paid: 900, consignment: true }]);
  assert.deepEqual(f, { total: 1030, paid: 880, unpaid: 150, fee: 10 + 30 + 70 });
});

test("only cards of a consignment owner carry the fee", () => {
  const f = liveFooter([{ amount: 80, paid: 0, consignment: true }, { amount: 250, paid: 0 }, { amount: 700, paid: 0, consignment: false }]);
  assert.equal(f.fee, 10);
  assert.equal(f.total, 1030);
});
