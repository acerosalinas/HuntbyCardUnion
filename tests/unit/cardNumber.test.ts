import assert from "node:assert/strict";
import { test } from "node:test";
import { CARD_CODE, dedupeReads, OcrWord, parseLines, ReadCode, readingOrder, rowAtSpot, tileRects } from "../../lib/tracker/cardNumber";

const word = (text: string, x0 = 0, y0 = 0): OcrWord => ({ text, x0, y0, x1: x0 + text.length * 10, y1: y0 + 20, confidence: 90 });
const codes = (text: string, onePiece = false) => parseLines([text.split(" ").map((t, i) => word(t, i * 100))], onePiece).map((r) => r.code);

test("reads Pokemon collector numbers, plain and lettered", () => {
  assert.deepEqual(codes("025/165"), ["025/165"]);
  assert.deepEqual(codes("MEW EN 4/102 *"), ["4/102"]);
  assert.deepEqual(codes("TG05/TG30"), ["TG05/TG30"]);
  assert.deepEqual(codes("GG12/GG70 205/165"), ["GG12/GG70", "205/165"]);
  assert.deepEqual(codes("025 / 165"), ["025/165"]);
  assert.deepEqual(codes("EN025/165"), ["025/165"]);
});

test("repairs letters only where a digit has to be", () => {
  assert.deepEqual(codes("O2S/I65"), ["025/165"]);
  assert.deepEqual(codes("TGO5/TG3O"), ["TG05/TG30"]);
  assert.deepEqual(codes("0P01-O2S", true), ["OP01-025"]);
});

test("ignores text that is not a collector number", () => {
  for (const text of ["HP 120", "SOS/BOB", "1/2", "1025/165", "025/1650", "TG05/GG30", "165", "OP01-025"]) assert.deepEqual(codes(text), [], text);
});

test("rejects a number that starts right after a lookalike or a dash: its first digit was likely misread", () => {
  for (const text of ["T25/165", "-25/165", "I125/165", "B025/165", "|125/165"]) assert.deepEqual(codes(text), [], text);
});

test("drops a reading with digits missing: a zero-padded number is as wide as its total", () => {
  assert.deepEqual(codes("098/18"), []);
  assert.deepEqual(codes("05/182"), []);
  assert.deepEqual(codes("01/15 006/091"), ["01/15", "006/091"]);
});

test("reads One Piece codes", () => {
  assert.deepEqual(codes("OP01-025 SR", true), ["OP01-025"]);
  assert.deepEqual(codes("ST01-001 EB01-001 PRB01-001 P-001", true), ["ST01-001", "EB01-001", "PRB01-001", "P-001"]);
  for (const text of ["025/165", "OP01-25", "UP-001", "OP1-025"]) assert.deepEqual(codes(text, true), [], text);
});

test("every parsed code passes the pattern the server accepts", () => {
  for (const code of ["025/165", "4/102", "TG05/TG30", "OP01-025", "P-001"]) assert.match(code, CARD_CODE);
  for (const code of ["", "025", "025/165'", "OP01-025 OR 1=1", "%/100"]) assert.doesNotMatch(code, CARD_CODE);
});

test("the box covers the words the number was read from", () => {
  const [read] = parseLines([[word("MEW", 0), word("025", 100, 5), word("/", 140), word("165", 160)]], false);
  assert.deepEqual([read.x0, read.y0, read.x1, read.y1], [100, 0, 190, 25]);
});

const read = (code: string, x0: number, y0: number, confidence = 90): ReadCode => ({ code, x0, y0, x1: x0 + 120, y1: y0 + 30, confidence });

test("the same number seen by two overlapping tiles is one card, two far apart are two copies", () => {
  assert.equal(dedupeReads([read("025/165", 100, 100), read("025/165", 104, 102)]).length, 1);
  assert.equal(dedupeReads([read("025/165", 100, 100), read("025/165", 1100, 100)]).length, 2);
});

test("two readings of one spot keep the fuller number, then the more confident one", () => {
  assert.deepEqual(dedupeReads([read("5/165", 100, 100, 99), read("025/165", 90, 100, 60)]).map((r) => r.code), ["025/165"]);
  assert.deepEqual(dedupeReads([read("026/165", 100, 100, 50), read("025/165", 100, 100, 80)]).map((r) => r.code), ["025/165"]);
});

test("a tapped number repeats a row, corrects the one misread at that spot, or is new", () => {
  const rows = [{ id: "typed" }, { id: "misread", read: read("25/165", 110, 100) }, { id: "other", read: read("004/165", 1100, 100) }];
  assert.deepEqual(rowAtSpot(rows, read("125/165", 100, 100), { x: 105, y: 115 }), { row: rows[1], match: "misread" });
  assert.deepEqual(rowAtSpot(rows, read("004/165", 1104, 102), { x: 1150, y: 115 }), { row: rows[2], match: "same" });
  assert.equal(rowAtSpot(rows, read("125/165", 100, 1300), { x: 150, y: 1315 }), null);
});

test("a tap only corrects a row when it lands on or right beside that row's number", () => {
  const rows = [{ read: read("025/165", 1000, 100) }];
  const match = (x: number, y: number) => rowAtSpot(rows, read("026/165", 1010, 100), { x, y })?.match;
  for (const [x, y] of [[1060, 115], [900, 115], [1220, 115], [1060, 230]]) assert.equal(match(x, y), "misread", `${x},${y}`);
  for (const [x, y] of [[800, 115], [1300, 115], [1060, 300]]) assert.equal(match(x, y), "unsure", `${x},${y}`);
});

test("a tap that reads only part of a row's number never corrects it, wherever it lands", () => {
  const rows = [{ read: read("125/165", 1000, 100) }];
  for (const clipped of ["25/165", "125/16"]) assert.deepEqual(rowAtSpot(rows, read(clipped, 1020, 100), { x: 1060, y: 115 }), { row: rows[0], match: "unsure" });
});

test("orders cards left to right, top to bottom, allowing a tilted photo", () => {
  const reads = [read("3/99", 2000, 140), read("5/99", 1000, 1300), read("1/99", 100, 100), read("4/99", 100, 1250), read("2/99", 1000, 120)];
  assert.deepEqual(readingOrder(reads).map((r) => r.code), ["1/99", "2/99", "3/99", "4/99", "5/99"]);
});

test("tiles cover the whole picture with overlap and never run past the edge", () => {
  const tiles = tileRects(3000, 2200, 1000, 150);
  for (const t of tiles) assert.ok(t.left >= 0 && t.top >= 0 && t.left + t.width <= 3000 && t.top + t.height <= 2200);
  assert.deepEqual([...new Set(tiles.map((t) => t.left))], [0, 850, 1700, 2000]);
  assert.deepEqual([...new Set(tiles.map((t) => t.top))], [0, 850, 1200]);
  assert.deepEqual(tileRects(600, 400, 1000, 150), [{ left: 0, top: 0, width: 600, height: 400 }]);
});
