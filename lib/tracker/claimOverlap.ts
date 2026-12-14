import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { paymentsCoveringSales } from "./coverage";
import { loadTrackerData } from "./data";
import { proofOverlap, ProofOverlap } from "./proofWarnings";

/** How much of a waiting proof is for cards already paid (null when none). Used to refuse a confirm that wasn't explicitly acknowledged. */
export async function claimOverlap(ownerId: string, claimId: string): Promise<ProofOverlap | null> {
  const { data: rows, error } = await createAdminClient().from("tracker_claim_cards").select("sale_id, amount").eq("claim_id", claimId);
  if (error) throw new Error(error.message);
  const ledger = await loadTrackerData(ownerId);
  return proofOverlap({
    claimCards: (rows ?? []).map((r) => ({ saleId: r.sale_id as string, amount: Number(r.amount) })),
    sales: new Map(ledger.sales.map((s) => [s.id, { cardName: s.cardName, amount: s.amount }])),
    paidBySale: ledger.paidBySale,
    coveredBy: paymentsCoveringSales({
      sales: ledger.sales,
      liveDates: new Map(ledger.lives.map((l) => [l.id, l.liveDate])),
      payments: ledger.payments,
      strict: ledger.settings.strictPayments,
    }),
  });
}
