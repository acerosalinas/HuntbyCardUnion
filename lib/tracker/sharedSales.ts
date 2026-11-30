import { consignmentFee } from "./consignment";
import { round2 } from "./money";

export interface SharedSaleInput {
  id: string;
  customerId: string;
  liveId: string;
  cardName: string;
  amount: number;
  ownerTag: string | null;
}

export interface SharedSaleRow {
  id: string;
  cardName: string;
  customerName: string;
  amount: number;
  paid: number;
  status: "PAID" | "PARTIAL" | "UNPAID";
}

export interface SharedLive {
  liveId: string;
  title: string;
  liveDate: string;
  rows: SharedSaleRow[];
  total: number;
  paid: number;
  /** Consignment fee on these cards (0 unless the live is a consignment live). */
  fee: number;
}

/**
 * What a linked admin sees of a tracker: only the cards tagged with THEIR owner code, grouped by live (newest first), each with whether the
 * customer has paid it. Nothing else leaves the server - no other owners' cards, no addresses, no payments or proofs.
 */
export function sharedSalesFor(
  code: string,
  sales: SharedSaleInput[],
  lives: { id: string; title: string; liveDate: string; isConsignment?: boolean }[],
  customerName: (id: string) => string,
  paidOf: (saleId: string) => number,
): SharedLive[] {
  const out: SharedLive[] = [];
  for (const live of [...lives].sort((a, b) => b.liveDate.localeCompare(a.liveDate))) {
    const rows: SharedSaleRow[] = sales
      .filter((s) => s.liveId === live.id && s.ownerTag === code)
      .map((s) => {
        const paid = Math.min(s.amount, Math.max(0, paidOf(s.id)));
        return { id: s.id, cardName: s.cardName, customerName: customerName(s.customerId), amount: s.amount, paid, status: paid >= s.amount - 0.004 ? "PAID" : paid > 0.004 ? "PARTIAL" : "UNPAID" } as SharedSaleRow;
      });
    if (rows.length === 0) continue;
    out.push({ liveId: live.id, title: live.title, liveDate: live.liveDate, rows, total: round2(rows.reduce((n, r) => n + r.amount, 0)), paid: round2(rows.reduce((n, r) => n + r.paid, 0)), fee: live.isConsignment ? round2(rows.reduce((n, r) => n + consignmentFee(r.amount), 0)) : 0 });
  }
  return out;
}
