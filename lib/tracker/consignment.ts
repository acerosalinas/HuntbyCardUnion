import { round2 } from "./money";

/** One row of the fee table, for display. */
export const CONSIGNMENT_TIERS = [
  { label: "Under ₱100", fee: "₱10" },
  { label: "₱100–300", fee: "₱30" },
  { label: "₱300–500", fee: "₱50" },
  { label: "Over ₱500", fee: "10% of price" },
] as const;

/** Flat fee for one card, by its price. A price exactly on a border takes the lower tier (₱300 -> ₱30, ₱500 -> ₱50). */
export function consignmentFee(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (price < 100) return 10;
  if (price <= 300) return 30;
  if (price <= 500) return 50;
  return round2(price * 0.1);
}

/** Totals under a live's table (the fee counts only cards flagged consignment, i.e. whose owner has it switched on): what was sold, what is paid and unpaid of it, and the consignment fee on those cards. */
export function liveFooter(cards: { amount: number; paid: number; consignment?: boolean }[]) {
  const total = round2(cards.reduce((n, c) => n + c.amount, 0));
  const paid = round2(cards.reduce((n, c) => n + Math.min(c.amount, Math.max(0, c.paid)), 0));
  return { total, paid, unpaid: round2(total - paid), fee: round2(cards.reduce((n, c) => n + (c.consignment ? consignmentFee(c.amount) : 0), 0)) };
}
