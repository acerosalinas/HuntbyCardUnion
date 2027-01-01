import { MAX_AMOUNT } from "./money";

/** The most cards one save takes. */
export const MAX_CARDS = 100;

/** One card in the photo list, as it is being typed. */
export type DraftRow = { cardName: string; ownerTag: string | null; amount: string; catalogCardId?: string | null };

/** Whether a new lookup must leave the row's card alone: the seller chose it, or has already priced it or given it an owner. */
export function holdsName(row: Pick<DraftRow, "cardName" | "ownerTag" | "amount"> & { manual: boolean }) {
  return !!row.cardName && (row.manual || !!row.amount || !!row.ownerTag);
}

/** The list with new rows on the end, cut to what one save takes, and how many did not fit. */
export function mergeRows<T>(kept: T[], added: T[]) {
  const all = [...kept, ...added];
  return { rows: all.slice(0, MAX_CARDS), dropped: Math.max(0, all.length - MAX_CARDS) };
}

/** The rows ready to save, with the price as a number - or null if there are none or any card is missing its name or owner, or a price the server would accept. */
export function readyRows(rows: DraftRow[]) {
  const ready = rows.flatMap(({ cardName, ownerTag, amount, ...rest }) => {
    const value = Number(amount);
    if (!cardName.trim() || !ownerTag || !amount.trim() || !Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) return [];
    return [{ ...rest, cardName, ownerTag, amount: value }];
  });
  return rows.length > 0 && ready.length === rows.length ? ready : null;
}
