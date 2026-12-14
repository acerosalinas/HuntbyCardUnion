import { round2 } from "./money";

/** One line of a customer's account history, in date order, with what they owe after it. */
export interface AccountEntry {
  id: string;
  date: string;
  kind: "CARD" | "PAYMENT" | "SHIPPING_PAYMENT";
  label: string;
  /** Added to what they owe (a card). */
  charged: number;
  /** Taken off what they owe (a card payment). Shipping payments show their amount but never change the card balance. */
  paid: number;
  /** After this line: positive = owes, negative = credit. */
  balance: number;
  /** Set when this payment was ticked against cards that earlier payments had already paid in full. */
  doublePaid: { extra: number; cards: string[] } | null;
}

export interface AccountLogInput {
  sales: { id: string; liveId: string; cardName: string; amount: number; createdAt: string }[];
  lives: { id: string; title: string; liveDate: string }[];
  payments: {
    id: string;
    amount: number;
    purpose: "CARDS" | "SHIPPING";
    method: string;
    paidOn: string;
    createdAt: string;
    note: string | null;
    allocations: { saleId: string; amount: number }[];
  }[];
}

/**
 * Every card and payment in date order (a card on its live's date, a payment on the date it was paid; same day: cards first, then in the
 * order they were entered) with a running balance, so you can see where a credit or a debt came from. A payment that pays a card already
 * covered by earlier payments is flagged: that is the usual sign the same money was recorded twice.
 */
export function buildAccountLog({ sales, lives, payments }: AccountLogInput): AccountEntry[] {
  const liveById = new Map(lives.map((l) => [l.id, l]));
  const saleById = new Map(sales.map((s) => [s.id, s]));

  // Walk payments in the order they were recorded to find the ones that pay a card twice.
  const ticked = new Map<string, number>();
  const doubles = new Map<string, { extra: number; cards: string[] }>();
  for (const p of [...payments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (p.purpose !== "CARDS") continue;
    let extra = 0;
    const cards: string[] = [];
    for (const a of p.allocations) {
      const sale = saleById.get(a.saleId);
      if (!sale) continue;
      const before = ticked.get(a.saleId) ?? 0;
      const over = round2(Math.min(a.amount, Math.max(0, before + a.amount - sale.amount)));
      if (over > 0.004) {
        extra = round2(extra + over);
        cards.push(sale.cardName);
      }
      ticked.set(a.saleId, round2(before + a.amount));
    }
    if (extra > 0) doubles.set(p.id, { extra, cards });
  }

  const lines = [
    ...sales.map((s) => {
      const live = liveById.get(s.liveId);
      return {
        sort: `${live?.liveDate ?? ""}|0|${s.createdAt}`,
        entry: { id: s.id, date: live?.liveDate ?? "", kind: "CARD" as const, label: `${s.cardName}${live ? ` · ${live.title}` : ""}`, charged: s.amount, paid: 0, doublePaid: null },
      };
    }),
    ...payments.map((p) => ({
      sort: `${p.paidOn}|1|${p.createdAt}`,
      entry: {
        id: p.id,
        date: p.paidOn,
        kind: p.purpose === "SHIPPING" ? ("SHIPPING_PAYMENT" as const) : ("PAYMENT" as const),
        label: `${p.purpose === "SHIPPING" ? "Shipping fee payment" : "Payment"} · ${p.method === "GCASH" ? "GCash" : "Maribank"}${p.note ? ` · ${p.note}` : ""}`,
        charged: 0,
        paid: p.amount,
        doublePaid: doubles.get(p.id) ?? null,
      },
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  let balance = 0;
  return lines.map(({ entry }) => {
    balance = round2(balance + entry.charged - (entry.kind === "PAYMENT" ? entry.paid : 0));
    return { ...entry, balance };
  });
}
