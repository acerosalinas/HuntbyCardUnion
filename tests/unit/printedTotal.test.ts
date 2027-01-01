import assert from "node:assert/strict";
import { test } from "node:test";
import { printedTotal, setTotal } from "../../scripts/printedTotal.mjs";

test("takes the set total from a TCGplayer card number", () => {
  for (const [number, total] of [["001/172", 172], ["743/742", 742], ["005/063 ", 63], ["056/184 (Top Left)", 184], ["073/076 / 074/076", 76]] as const) assert.equal(printedTotal(number), total, number);
});

test("a promo's letters after the slash mean it has no numeric total", () => {
  for (const number of ["005/M-P", "211/SV-P", "028/DPt-P", "009/P", "017/PLAY"]) assert.equal(printedTotal(number), 0, number);
});

test("a number that doesn't say stays unknown", () => {
  for (const number of ["GG05/GG70", "025", "001/", "001/-", "001/000", "R/RGB", "Recommended Rules No. 2", "", undefined]) assert.equal(printedTotal(number), null, String(number));
});

test("takes a TCGdex set's official count, and 0 only for a promo set", () => {
  assert.equal(setTotal({ id: "SV2a", name: "151", cardCount: { official: 165 } }), 165);
  assert.equal(setTotal({ id: "tk-ex-p", name: "EX trainer Kit 2 (Plusle)", cardCount: { official: 12 } }), 12);
  assert.equal(setTotal({ id: "SV-P", name: "", cardCount: { official: 0 } }), 0);
  assert.equal(setTotal({ id: "SV-P", name: "", cardCount: { official: 290 } }), 0);
  assert.equal(setTotal({ id: "mep", name: "MEP Black Star Promos", cardCount: { official: 0 } }), 0);
  assert.equal(setTotal({ id: "new", name: "Just announced", cardCount: { official: 0 } }), null);
  assert.equal(setTotal({ id: "new", name: "Some Promos" }), null);
});
