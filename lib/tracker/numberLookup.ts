/**
 * Which catalog cards a read collector number can be (pure - the database reads are passed in).
 * A card is only filled in without asking when there is exactly one match and the set is certain.
 */

export type Lang = "en" | "ja";
export interface Found<T> {
  cards: T[];
  /** False when the set could not be checked against the printed total. */
  confirmed: boolean;
  /** The number as read may have lost a leading digit ("125" read as "25" still matches the card "025"). */
  short?: boolean;
}

export interface PokemonFilter {
  localIds: string[];
  /** The set's printed total to match; null = sets whose total isn't known (promos known to have none are stored as 0, and never match a total); "any" = don't look. */
  total: number | null | "any";
  limit: number;
}

const LIMIT = 6;
// With no set totals at all (the migration hasn't run), a number matches nearly every set, so more are offered to pick from.
const UNFILTERED_LIMIT = 24;

/** `read` returns null when the set total column doesn't exist yet. */
export async function lookupPokemon<T extends { number: string }>(code: string, read: (filter: PokemonFilter) => Promise<T[] | null>): Promise<Found<T>> {
  const [number, total] = code.split("/");
  const letters = number.replace(/\d/g, "");
  const digits = String(Number(number.slice(letters.length)));
  // The catalog stores "4", "04" or "004" depending on the set.
  const localIds = [...new Set([1, 2, 3].map((width) => letters + digits.padStart(width, "0")))];

  // Numbers are padded to the width of the total, so a shorter read that is not the card's own number is suspect.
  const isShort = (cards: T[]) => number.length < total.length && !cards.some((c) => c.number === number);

  // "TG05/TG30": the letters already say which run of cards it is, and that total is not the set's.
  if (letters) {
    const cards = (await read({ localIds, total: "any", limit: LIMIT })) ?? [];
    return { cards, confirmed: true, short: isShort(cards) };
  }

  // "/000" is a misread, and 0 is how promos are stored: -1 matches nothing.
  const exact = await read({ localIds, total: Number(total) || -1, limit: LIMIT });
  if (exact === null) return { cards: (await read({ localIds, total: "any", limit: UNFILTERED_LIMIT })) ?? [], confirmed: false };
  // A card from a set with no stored total could be the one in hand too.
  const unknown = (await read({ localIds, total: null, limit: LIMIT })) ?? [];
  const cards = [...exact, ...unknown];
  if (exact.length === 0) return { cards, confirmed: false };
  return { cards, confirmed: unknown.length === 0, short: isShort(cards) };
}

/** A One Piece code names its set, so there is nothing to confirm. */
export async function lookupOnePiece<T>(code: string, lang: Lang, read: (code: string, lang: Lang) => Promise<T[]>): Promise<Found<T>> {
  return { cards: await read(code, lang), confirmed: true };
}

/** The chosen language first; if it has nothing, the other language's cards are offered, never filled in. */
export async function resolveNumber<T>(lang: Lang, find: (lang: Lang) => Promise<Found<T>>): Promise<{ cards: T[]; autoFill: boolean; note: string | null }> {
  let found = await find(lang);
  const notes: string[] = [];
  if (found.cards.length === 0) {
    const other = lang === "en" ? "ja" : "en";
    found = await find(other);
    if (found.cards.length > 0) notes.push(`Only found in ${other === "ja" ? "Japanese" : "English"}`);
  }
  if (found.cards.length > 0 && !found.confirmed) notes.push(notes.length ? "set not confirmed" : "Set not confirmed");
  if (found.cards.length > 0 && found.short) notes.push(notes.length ? "check the number" : "Check the number");
  return { cards: found.cards, autoFill: notes.length === 0 && found.cards.length === 1, note: notes.join(", ") || null };
}
