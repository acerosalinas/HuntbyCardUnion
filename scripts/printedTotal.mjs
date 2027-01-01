// What goes in pokemon_catalog_cards.set_official: the total printed on the card, 0 when it is known to have no numeric
// total (promos print letters instead: "001/SV-P"), or null when it is not known.

/**
 * From TCGplayer's number: "001/172" -> 172, "005/M-P" -> 0, anything else -> null.
 * @param {string | undefined} number
 * @returns {number | null}
 */
export function printedTotal(number) {
  const after = /^[^/]*\d[^/]*\/\s*([A-Za-z0-9-]+)/.exec(number ?? "")?.[1] ?? "";
  if (/^\d+$/.test(after)) return Number(after) || null;
  return /^[A-Za-z][A-Za-z-]*$/.test(after) ? 0 : null;
}

/**
 * From a TCGdex set. An official count of 0 is only believed for a promo set: it could also be a new set not filled in yet.
 * Japanese promo sets ("SV-P") are 0 whatever the count, which for a promo set is how many cards are out so far.
 * @param {{ id: string, name?: string, cardCount?: { official?: number } }} set
 * @returns {number | null}
 */
export function setTotal(set) {
  if (/-P$/.test(set.id)) return 0;
  const official = set.cardCount?.official;
  return official === 0 && /promo/i.test(set.name ?? "") ? 0 : official || null;
}
