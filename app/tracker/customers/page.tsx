import { requireTrackerAdminOrRedirect } from "@/lib/tracker/auth";
import { loadTrackerData } from "@/lib/tracker/data";
import { CustomersView, CustomerRow } from "@/components/tracker/CustomersView";
import { LinkSuggestions } from "@/components/tracker/LinkSuggestions";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadMarketplaceClaims } from "@/lib/tracker/marketplaceData";
import { marketplaceSummary, suggestLinks } from "@/lib/tracker/marketplaceLink";

export const dynamic = "force-dynamic";

export default async function TrackerCustomersPage() {
  const admin = await requireTrackerAdminOrRedirect();
  const db = createAdminClient();

  // Everything below is started at once instead of one after another (each step used to wait for the one before it, and every step is a trip to the database).
  // The marketplace orders only need the ids of the linked accounts, which a tiny query gives, so they load while the main ledger is still loading.
  const marketP = (async () => {
    const { data: linked, error } = await db.from("tracker_customers").select("buyer_id").eq("owner_id", admin.id).not("buyer_id", "is", null);
    if (error) throw new Error(error.message);
    const buyerIds = (linked ?? []).map((r) => r.buyer_id as string);
    return { buyerIds, claims: await loadMarketplaceClaims(db, admin.id, buyerIds) };
  })();
  // Accounts that might be customers who aren't linked yet - offered for confirmation, never linked automatically. Pages are asked for together.
  const profilesP = (async () => {
    const profiles: { id: string; handle: string; fullName: string }[] = [];
    const pages = await Promise.all(Array.from({ length: 5 }, (_, i) => db.from("profiles").select("id, handle, full_name").order("id").range(i * 1000, i * 1000 + 999)));
    for (const { data: page } of pages) for (const p of page ?? []) profiles.push({ id: p.id as string, handle: p.handle as string, fullName: (p.full_name as string | null) ?? "" });
    return profiles;
  })();
  for (const p of [marketP, profilesP]) p.catch(() => undefined); // an early failure must not be reported as unhandled while the ledger is still loading

  const data = await loadTrackerData(admin.id, { images: false });

  const lastPaymentByCustomer = new Map<string, string>();
  for (const p of data.payments) {
    const current = lastPaymentByCustomer.get(p.customerId);
    if (!current || p.paidOn > current) lastPaymentByCustomer.set(p.customerId, p.paidOn);
  }

  const { buyerIds: linkedBuyerIds, claims: marketClaims } = await marketP;
  const marketUnpaidByBuyer = new Map<string, number>();
  for (const buyerId of linkedBuyerIds) marketUnpaidByBuyer.set(buyerId, marketplaceSummary(marketClaims.filter((c) => c.buyerId === buyerId)).unpaid);

  let suggestions: ReturnType<typeof suggestLinks> = [];
  if (data.customers.some((c) => !c.buyerId)) {
    suggestions = suggestLinks(data.customers.map((c) => ({ id: c.id, name: c.name, buyerId: c.buyerId })), await profilesP);
  }

  const cardsPaidByCustomer = new Map<string, number>();
  for (const x of data.sales) cardsPaidByCustomer.set(x.customerId, (cardsPaidByCustomer.get(x.customerId) ?? 0) + (data.paidBySale[x.id] ?? 0));

  const rows: CustomerRow[] = data.customers.map((c) => ({
    id: c.id,
    name: c.name,
    islandGroup: c.islandGroup,
    totals: data.totalsByCustomer[c.id],
    marketUnpaid: c.buyerId ? (marketUnpaidByBuyer.get(c.buyerId) ?? 0) : 0,
    lastPaymentOn: lastPaymentByCustomer.get(c.id) ?? null,
    cardsPaid: cardsPaidByCustomer.get(c.id) ?? 0,
  }));

  return (
    <div className="space-y-4">
      <LinkSuggestions suggestions={suggestions} />
      <CustomersView rows={rows} />
    </div>
  );
}
