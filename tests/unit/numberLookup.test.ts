import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupOnePiece, lookupPokemon, PokemonFilter, resolveNumber } from "../../lib/tracker/numberLookup";

/** A fake catalog: answers each filter from a list, and remembers what was asked. */
function catalog(answer: (f: PokemonFilter) => { number: string }[] | null) {
  const asked: PokemonFilter[] = [];
  return { asked, read: async (f: PokemonFilter) => (asked.push(f), answer(f)) };
}
const card = (number: string) => ({ number });
const matching = (number: string) => catalog((f) => (f.total === null ? [] : [card(number)]));

test("matches the number in any padding against the set total, and checks for sets with no total", async () => {
  const db = matching("004");
  assert.deepEqual(await lookupPokemon("004/102", db.read), { cards: [card("004")], confirmed: true, short: false });
  assert.deepEqual(db.asked, [
    { localIds: ["4", "04", "004"], total: 102, limit: 6 },
    { localIds: ["4", "04", "004"], total: null, limit: 6 },
  ]);
});

test("a row with no set total could be it too, so the match is offered but not confirmed", async () => {
  const db = catalog((f) => (f.total === null ? [card("025")] : [card("025")]));
  assert.deepEqual(await lookupPokemon("025/165", db.read), { cards: [card("025"), card("025")], confirmed: false, short: false });
});

test("a number shorter than its total that only matches a zero-padded card may have lost a digit", async () => {
  assert.equal((await lookupPokemon("25/165", matching("025").read)).short, true);
  assert.equal((await lookupPokemon("4/102", matching("4").read)).short, false);
  assert.equal((await lookupPokemon("025/165", matching("025").read)).short, false);
});

test("a lettered number that only matches a zero-padded card may have lost a digit too", async () => {
  assert.equal((await lookupPokemon("GG5/GG70", matching("GG05").read)).short, true);
  assert.equal((await lookupPokemon("RC5/RC32", matching("RC5").read)).short, false);
});

test("falls back to rows with no set total, unconfirmed", async () => {
  const db = catalog((f) => (f.total === null ? [card("025")] : []));
  assert.deepEqual(await lookupPokemon("025/165", db.read), { cards: [card("025")], confirmed: false });
  assert.deepEqual(db.asked.map((f) => f.total), [165, null]);
});

test("before the migration (no set_official column) it offers number-only candidates, unconfirmed", async () => {
  const db = catalog((f) => (f.total === "any" ? [card("025")] : null));
  assert.deepEqual(await lookupPokemon("025/165", db.read), { cards: [card("025")], confirmed: false });
  assert.deepEqual(db.asked.map((f) => f.total), [165, "any"]);
});

test("lettered numbers ignore the total", async () => {
  const db = catalog(() => [card("TG05")]);
  assert.deepEqual(await lookupPokemon("TG05/TG30", db.read), { cards: [card("TG05")], confirmed: true, short: false });
  assert.deepEqual(db.asked, [{ localIds: ["TG5", "TG05", "TG005"], total: "any", limit: 6 }]);
});

test("One Piece asks for the code in the chosen language", async () => {
  const asked: unknown[] = [];
  const result = await lookupOnePiece("OP01-025", "ja", async (code, lang) => (asked.push([code, lang]), ["e"]));
  assert.deepEqual(result, { cards: ["e"], confirmed: true });
  assert.deepEqual(asked, [["OP01-025", "ja"]]);
});

const found = (cards: string[], confirmed = true, short = false) => ({ cards, confirmed, short });
const byLang = (en: ReturnType<typeof found>, ja = found([])) => async (lang: "en" | "ja") => (lang === "en" ? en : ja);

test("fills a row only for a single confirmed match in the chosen language", async () => {
  assert.deepEqual(await resolveNumber("en", byLang(found(["a"]))), { cards: ["a"], autoFill: true, note: null });
  assert.deepEqual(await resolveNumber("en", byLang(found(["a", "b"]))), { cards: ["a", "b"], autoFill: false, note: null });
  assert.deepEqual(await resolveNumber("en", byLang(found(["a"], false))), { cards: ["a"], autoFill: false, note: "Set not confirmed" });
});

test("offers the other language's matches without filling them in", async () => {
  assert.deepEqual(await resolveNumber("en", byLang(found([]), found(["j"]))), { cards: ["j"], autoFill: false, note: "Only found in Japanese" });
  assert.deepEqual(await resolveNumber("ja", byLang(found(["a"], false), found([]))), { cards: ["a"], autoFill: false, note: "Only found in English, set not confirmed" });
  assert.deepEqual(await resolveNumber("en", byLang(found([]))), { cards: [], autoFill: false, note: null });
});

test("does not fill in a number that may have lost a digit", async () => {
  assert.deepEqual(await resolveNumber("en", byLang(found(["a"], true, true))), { cards: ["a"], autoFill: false, note: "Check the number" });
});

/** A catalog that applies the total the way the database query does: 0 = known to have no numeric total, null = unknown. */
const stored = (rows: { number: string; total: number | null }[]) => async (f: PokemonFilter) => rows.filter((r) => f.localIds.includes(r.number) && (f.total === "any" || r.total === f.total));

test("a promo known to have no numeric total does not stand in the way of a numbered card", async () => {
  const [set, promo, unknown] = [{ number: "025", total: 165 }, { number: "025", total: 0 }, { number: "025", total: null }];
  assert.deepEqual(await lookupPokemon("025/165", stored([set, promo])), { cards: [set], confirmed: true, short: false });
  assert.deepEqual(await lookupPokemon("025/165", stored([promo])), { cards: [], confirmed: false });
  assert.deepEqual(await lookupPokemon("025/165", stored([set, promo, unknown])), { cards: [set, unknown], confirmed: false, short: false });
});

test("a total misread as zeros does not match the promos", async () => {
  assert.deepEqual(await lookupPokemon("025/000", stored([{ number: "025", total: 0 }])), { cards: [], confirmed: false });
});

test("a lettered number still finds a card with no numeric total", async () => {
  const promo = { number: "TG05", total: 0 };
  assert.deepEqual(await lookupPokemon("TG05/TG30", stored([promo])), { cards: [promo], confirmed: true, short: false });
});
