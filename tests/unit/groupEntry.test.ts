import assert from "node:assert/strict";
import { test } from "node:test";
import { holdsName, MAX_CARDS, mergeRows, readyRows } from "../../lib/tracker/groupEntry";
import { MAX_AMOUNT } from "../../lib/tracker/money";

const row = { cardName: "Perona OP01-077", ownerTag: "A", amount: "150" };

test("returns the rows with the price as a number when every card is complete", () => {
  assert.deepEqual(readyRows([row, { ...row, amount: "0" }]), [
    { cardName: "Perona OP01-077", ownerTag: "A", amount: 150 },
    { cardName: "Perona OP01-077", ownerTag: "A", amount: 0 },
  ]);
});

test("is not ready with no cards", () => {
  assert.equal(readyRows([]), null);
});

test("is not ready while any card is missing a name, owner or valid price", () => {
  for (const bad of [{ cardName: "  " }, { ownerTag: null }, { amount: "" }, { amount: "." }]) {
    assert.equal(readyRows([row, { ...row, ...bad }]), null, JSON.stringify(bad));
  }
});

test("is not ready when a price is above the limit the server accepts", () => {
  assert.ok(readyRows([{ ...row, amount: String(MAX_AMOUNT) }]));
  assert.equal(readyRows([row, { ...row, amount: String(MAX_AMOUNT + 1) }]), null);
});

test("a lookup must not replace a name the seller chose, or one already priced or given an owner", () => {
  const blank = { cardName: "Perona", ownerTag: null, amount: "", manual: false };
  assert.equal(holdsName(blank), false);
  assert.equal(holdsName({ ...blank, manual: true }), true);
  assert.equal(holdsName({ ...blank, amount: "150" }), true);
  assert.equal(holdsName({ ...blank, ownerTag: "A" }), true);
  assert.equal(holdsName({ ...blank, cardName: "", amount: "150" }), false);
});

test("adding read cards stops at the limit and counts the ones left out", () => {
  const kept = Array.from({ length: MAX_CARDS - 1 }, (_, i) => i);
  assert.deepEqual(mergeRows(kept, [100, 101, 102]), { rows: [...kept, 100], dropped: 2 });
  assert.deepEqual(mergeRows([1], [2]), { rows: [1, 2], dropped: 0 });
});
