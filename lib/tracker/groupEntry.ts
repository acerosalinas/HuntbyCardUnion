import { MAX_AMOUNT } from "./money";

/** The most cards one save takes. */
export const MAX_CARDS = 100;

/** One card in the photo list, as it is being typed. */
export type DraftRow = { cardName: string; ownerTag: string | null; amount: string; catalogCardId?: string | null };

/** The rows ready to save, with the price as a number - or null if there are none or any card is missing its name or owner, or a price the server would accept. */
export function readyRows(rows: DraftRow[]) {
  const ready = rows.flatMap(({ cardName, ownerTag, amount, ...rest }) => {
    const value = Number(amount);
    if (!cardName.trim() || !ownerTag || !amount.trim() || !Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) return [];
    return [{ ...rest, cardName, ownerTag, amount: value }];
  });
  return rows.length > 0 && ready.length === rows.length ? ready : null;
}
