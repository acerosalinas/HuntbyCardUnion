import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeCustomerTotals, CustomerTotals } from "./money";
import { IslandGroup, islandGroupForRegion } from "./regions";
import { NEW_ACCOUNT_OWNER_LABELS, OwnerLabel, allocateCardPayments, liveBalances, normalizeOwnerTag } from "./split";
import type { Installment } from "./installments";
import type { PendingProofInfo } from "./proofWarnings";

export interface TrackerSettings {
  luzonFee: number;
  visayasMindanaoFee: number;
  paymentInstructions: string;
  showAddressOnInvoice: boolean;
  /** A payment made for a live only pays that live's cards (see allocateCardPayments). */
  strictPayments: boolean;
  /** Owner tags for cards, e.g. A = AC, S = Shane. */
  ownerLabels: OwnerLabel[];
  /** Public URLs of the uploaded payment QR images, or null. */
  gcashQrUrl: string | null;
  maribankQrUrl: string | null;
}

export const DEFAULT_SETTINGS: TrackerSettings = {
  luzonFee: 64,
  visayasMindanaoFee: 94,
  paymentInstructions: "",
  showAddressOnInvoice: true,
  strictPayments: false,
  ownerLabels: NEW_ACCOUNT_OWNER_LABELS,
  gcashQrUrl: null,
  maribankQrUrl: null,
};

export interface TrackerCustomer {
  id: string;
  name: string;
  region: string | null;
  provinceCity: string | null;
  barangay: string | null;
  zip: string | null;
  street: string | null;
  /** Derived from the region on every read, so it can't go stale. */
  islandGroup: IslandGroup | null;
  address: string | null;
  /** Marketplace buyer account this customer is linked to (they can sign in and see their own orders), or null. */
  buyerId: string | null;
}
export interface TrackerLive {
  id: string;
  title: string;
  liveDate: string;
}
export interface TrackerSale {
  id: string;
  customerId: string;
  liveId: string;
  cardName: string;
  amount: number;
  forShipping: boolean;
  /** Owner code ("A", "S", ...) or null when untagged. */
  ownerTag: string | null;
  shipmentId: string | null;
  /** When a not-for-shipping card was handed over, or null. */
  distributedAt: string | null;
  /** Raw catalog picture of the card this was picked from (pass it through catalogImageUrl), or null when it was typed in by name. */
  image: string | null;
  createdAt: string;
}
export interface TrackerPayment {
  id: string;
  customerId: string;
  amount: number;
  method: "GCASH" | "MARIBANK";
  purpose: "CARDS" | "SHIPPING";
  /** The live this payment was made for, or null = general (settles the oldest cards first). */
  liveId: string | null;
  /** Cards this payment was ticked against when it was recorded (empty = applied automatically). */
  allocations: { saleId: string; amount: number }[];
  paidOn: string;
  note: string | null;
  createdAt: string;
  /** When this payment's money was split between the card owners, or null while it is still waiting (cards payments only). */
  distributedAt: string | null;
}
export interface TrackerShipment {
  id: string;
  customerId: string;
  shippedOn: string;
  fee: number;
  prepaidApplied: number;
  islandGroup: IslandGroup | null;
  note: string | null;
}

export interface TrackerPlan {
  id: string;
  customerId: string;
  saleId: string;
  status: "REQUESTED" | "ACTIVE" | "DECLINED" | "CANCELLED";
  requestedBy: "CUSTOMER" | "ADMIN";
  note: string | null;
  declineReason: string | null;
  createdAt: string;
  installments: Installment[];
}

export interface TrackerPayout {
  id: string;
  liveId: string;
  /** Card owner code the money went to; null = cards with no owner tag. */
  recipientTag: string | null;
  amount: number;
  paidOn: string;
  note: string | null;
  /** The cards this handover covers, and who paid for them (empty for older handovers recorded as just an amount). */
  cards: { saleId: string | null; cardName: string; customerName: string; amount: number }[];
}

export interface TrackerData {
  settings: TrackerSettings;
  customers: TrackerCustomer[];
  lives: TrackerLive[];
  sales: TrackerSale[];
  payments: TrackerPayment[];
  shipments: TrackerShipment[];
  totalsByCustomer: Record<string, CustomerTotals>;
  /** Per customer, per live: what that live's order is worth and how much of it is paid (payments made for a live count there first). */
  liveBreakdown: Record<string, Record<string, { cards: number; paid: number }>>;
  /** How much of each card is paid (payments made for a live settle that live first). */
  paidBySale: Record<string, number>;
  payouts: TrackerPayout[];
  /** Open installment plans (requested or active), one per card at most. */
  plans: TrackerPlan[];
  /** For cards on an ACTIVE plan that still owe money: how much. Shipping such a card early gets a warning. */
  planUnpaidBySale: Record<string, number>;
  /** Customer proofs still waiting for review, with the cards they cover - used to warn before the same payment is recorded twice. */
  pendingProofs: PendingProofInfo[];
}

/** owner_labels is jsonb; fall back to the defaults if it's missing (migration not run yet) or malformed. */
export function parseOwnerLabels(raw: unknown): OwnerLabel[] {
  if (!Array.isArray(raw)) return NEW_ACCOUNT_OWNER_LABELS;
  const labels = raw
    .map((x) => ({
      code: normalizeOwnerTag((x as { code?: string })?.code) ?? "",
      name: String((x as { name?: string })?.name ?? "").trim(),
      active: (x as { active?: boolean })?.active !== false,
      consignment: (x as { consignment?: unknown })?.consignment === true,
      adminId: typeof (x as { adminId?: unknown })?.adminId === "string" ? ((x as { adminId: string }).adminId || null) : null,
    }))
    .filter((l) => l.code !== "" && l.name !== "");
  return labels.length > 0 ? labels : NEW_ACCOUNT_OWNER_LABELS;
}

const PAGE = 1000;

/** PostgREST caps a single response at 1000 rows - page through so a long-running ledger never silently truncates (and under-reports a balance). */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  // Three pages are asked for at once: a ledger of up to 3,000 rows then costs ONE round trip to the database instead of one per 1,000 rows
  // (pages past the end simply come back empty). Pages are still joined in order, so the result is identical.
  const AT_ONCE = 3;
  for (let from = 0; ; from += PAGE * AT_ONCE) {
    const pages = await Promise.all(Array.from({ length: AT_ONCE }, (_, i) => build(from + i * PAGE, from + (i + 1) * PAGE - 1)));
    for (const { data, error } of pages) {
      if (error) throw new Error(error.message);
      out.push(...(data ?? []));
      if (!data || data.length < PAGE) return out;
    }
  }
}

function addressLine(c: { street: string | null; barangay: string | null; province_city: string | null; zip: string | null }): string | null {
  const parts = [c.street, c.barangay ? `Brgy. ${c.barangay.replace(/^brgy\.?\s*/i, "")}` : null, c.province_city, c.zip]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(", ") : null;
}

/** Loads one admin's whole ledger. Pass { images: false } from a page that never shows card pictures to skip that extra round trip. Always scoped by owner_id - the service-role client bypasses RLS, so this filter IS the access control. */
export async function loadTrackerData(ownerId: string, opts: { images?: boolean } = {}): Promise<TrackerData> {
  const supabase = createAdminClient();

  // Tables added by later migrations. Each is fetched up front, IN PARALLEL with the main ledger below (they used to run one after
  // another, which put four extra round trips to the database on every page). One that doesn't exist yet just reads as empty.
  const optional = <T,>(missing: RegExp, run: () => Promise<T>, empty: T): Promise<T> => {
    const promise = run().catch((err: unknown) => {
      if (!missing.test(err instanceof Error ? err.message : "")) throw err;
      return empty;
    });
    promise.catch(() => undefined); // keep an early failure from being reported as unhandled while the main queries are still running
    return promise;
  };
  const allocationsP = optional(
    /tracker_payment_allocations|schema cache|does not exist/i,
    () => fetchAll<Record<string, unknown>>((f, t) => supabase.from("tracker_payment_allocations").select("payment_id, sale_id, amount").eq("owner_id", ownerId).range(f, t)),
    [] as Record<string, unknown>[],
  );
  const pendingProofsP = optional(
    /tracker_payment_claims|tracker_claim_cards|schema cache|does not exist/i,
    async () => {
      const claims = await fetchAll<Record<string, unknown>>((f, t) =>
        supabase.from("tracker_payment_claims").select("id, customer_id, cards_amount, created_at").eq("owner_id", ownerId).eq("status", "PENDING").range(f, t),
      );
      const claimIds = claims.map((c) => c.id as string);
      const cardRows = claimIds.length ? await fetchAll<Record<string, unknown>>((f, t) => supabase.from("tracker_claim_cards").select("claim_id, sale_id").in("claim_id", claimIds).range(f, t)) : [];
      return { claims, cardRows };
    },
    { claims: [] as Record<string, unknown>[], cardRows: [] as Record<string, unknown>[] },
  );
  const plansP = optional(
    /tracker_installment_plans|tracker_plan_installments|schema cache|does not exist/i,
    async () => {
      const planRows = await fetchAll<Record<string, unknown>>((f, t) =>
        supabase.from("tracker_installment_plans").select("*").eq("owner_id", ownerId).in("status", ["REQUESTED", "ACTIVE"]).range(f, t),
      );
      const planIds = planRows.map((r) => r.id as string);
      const installmentRows = planIds.length
        ? await fetchAll<Record<string, unknown>>((f, t) => supabase.from("tracker_plan_installments").select("*").in("plan_id", planIds).range(f, t))
        : [];
      return { planRows, installmentRows };
    },
    { planRows: [] as Record<string, unknown>[], installmentRows: [] as Record<string, unknown>[] },
  );
  const payoutsP = optional(
    /tracker_payouts|schema cache|does not exist/i,
    () => fetchAll<Record<string, unknown>>((f, t) => supabase.from("tracker_payouts").select("*").eq("owner_id", ownerId).order("paid_on", { ascending: false }).range(f, t)),
    [] as Record<string, unknown>[],
  );
  const payoutLinesP = optional(
    /tracker_payout_cards|schema cache|does not exist/i,
    () => fetchAll<Record<string, unknown>>((f, t) => supabase.from("tracker_payout_cards").select("payout_id, sale_id, card_name, customer_name, amount").eq("owner_id", ownerId).range(f, t)),
    [] as Record<string, unknown>[],
  );

  const [settingsRes, customerRows, liveRows, saleRows, paymentRows, shipmentRows] = await Promise.all([
    supabase.from("tracker_settings").select("*").eq("owner_id", ownerId).maybeSingle(),
    fetchAll<Record<string, string | null>>((f, t) =>
      supabase.from("tracker_customers").select("*").eq("owner_id", ownerId).order("name").range(f, t),
    ),
    fetchAll<Record<string, string>>((f, t) =>
      supabase
        .from("tracker_lives")
        .select("*")
        .eq("owner_id", ownerId)
        .order("live_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(f, t),
    ),
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase.from("tracker_sales").select("*").eq("owner_id", ownerId).order("created_at").range(f, t),
    ),
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase.from("tracker_payments").select("*").eq("owner_id", ownerId).order("paid_on", { ascending: false }).order("created_at", { ascending: false }).range(f, t),
    ),
    fetchAll<Record<string, unknown>>((f, t) =>
      supabase.from("tracker_shipments").select("*").eq("owner_id", ownerId).order("shipped_on", { ascending: false }).range(f, t),
    ),
  ]);
  if (settingsRes.error) throw new Error(settingsRes.error.message);

  const s = settingsRes.data;
  const settings: TrackerSettings = s
    ? {
        luzonFee: Number(s.luzon_fee),
        visayasMindanaoFee: Number(s.visayas_mindanao_fee),
        paymentInstructions: s.payment_instructions ?? "",
        showAddressOnInvoice: s.show_address_on_invoice,
        strictPayments: s.strict_payments === true,
        ownerLabels: parseOwnerLabels(s.owner_labels),
        gcashQrUrl: s.gcash_qr_url ?? null,
        maribankQrUrl: s.maribank_qr_url ?? null,
      }
    : DEFAULT_SETTINGS;

  const customers: TrackerCustomer[] = customerRows.map((c) => ({
    id: c.id as string,
    name: c.name as string,
    region: c.region,
    provinceCity: c.province_city,
    barangay: c.barangay,
    zip: c.zip,
    street: c.street,
    islandGroup: islandGroupForRegion(c.region),
    buyerId: (c.buyer_id as string | null | undefined) ?? null,
    address: addressLine(c as { street: string | null; barangay: string | null; province_city: string | null; zip: string | null }),
  }));
  const lives: TrackerLive[] = liveRows.map((l) => ({ id: l.id, title: l.title, liveDate: l.live_date }));
  // Pictures of the catalog cards the sales were picked from (best-effort: a card without a picture just has none).
  const imageByCatalogId = new Map<string, string>();
  const catalogIds = opts.images === false ? [] : [...new Set(saleRows.map((r) => r.catalog_card_id as string | null | undefined).filter((id): id is string => Boolean(id)))];
  // Batches of 100 ids run together (they used to run one after another: a long ledger meant a long queue of round trips).
  const picBatches: string[][] = [];
  for (let i = 0; i < catalogIds.length; i += 100) picBatches.push(catalogIds.slice(i, i + 100));
  const picResults = await Promise.all(picBatches.map((ids) => supabase.from("pokemon_catalog_cards").select("id, image_url").in("id", ids)));
  for (const { data: pics } of picResults) for (const pic of pics ?? []) if (pic.image_url) imageByCatalogId.set(pic.id as string, pic.image_url as string);
  const sales: TrackerSale[] = saleRows.map((r) => ({
    id: r.id as string,
    customerId: r.customer_id as string,
    liveId: r.live_id as string,
    cardName: r.card_name as string,
    amount: Number(r.amount),
    forShipping: r.for_shipping as boolean,
    ownerTag: normalizeOwnerTag(r.owner_tag as string | null | undefined),
    shipmentId: (r.shipment_id as string | null) ?? null,
    distributedAt: (r.distributed_at as string | null | undefined) ?? null,
    image: imageByCatalogId.get(r.catalog_card_id as string) ?? null,
    createdAt: r.created_at as string,
  }));
  const payments: TrackerPayment[] = paymentRows.map((r) => ({
    id: r.id as string,
    customerId: r.customer_id as string,
    amount: Number(r.amount),
    method: r.method as TrackerPayment["method"],
    purpose: r.purpose as TrackerPayment["purpose"],
    liveId: (r.live_id as string | null | undefined) ?? null,
    allocations: [],
    paidOn: r.paid_on as string,
    note: (r.note as string | null) ?? null,
    createdAt: r.created_at as string,
    distributedAt: (r.distributed_at as string | null | undefined) ?? null,
  }));
  const shipments: TrackerShipment[] = shipmentRows.map((r) => ({
    id: r.id as string,
    customerId: r.customer_id as string,
    shippedOn: r.shipped_on as string,
    fee: Number(r.fee),
    prepaidApplied: Number(r.prepaid_applied),
    islandGroup: (r.island_group as IslandGroup | null) ?? null,
    note: (r.note as string | null) ?? null,
  }));

  const totalsByCustomer: Record<string, CustomerTotals> = {};
  for (const c of customers) {
    totalsByCustomer[c.id] = computeCustomerTotals(
      sales.filter((x) => x.customerId === c.id).map((x) => ({ amount: x.amount, liveId: x.liveId, forShipping: x.forShipping, shipped: x.shipmentId !== null, distributed: x.distributedAt !== null })),
      payments.filter((x) => x.customerId === c.id),
      shipments.filter((x) => x.customerId === c.id),
    );
  }

  const liveDateById = new Map(lives.map((l) => [l.id, l.liveDate]));
  const splitSales = sales.map((x) => ({
    id: x.id,
    customerId: x.customerId,
    liveId: x.liveId,
    amount: x.amount,
    ownerTag: x.ownerTag,
    order: `${liveDateById.get(x.liveId) ?? ""}|${x.createdAt}`,
  }));
  // Cards a payment was ticked against. The table was added later; without its migration payments simply apply automatically.
  const byPayment = new Map<string, { saleId: string; amount: number }[]>();
  for (const r of await allocationsP) {
    const list = byPayment.get(r.payment_id as string) ?? [];
    list.push({ saleId: r.sale_id as string, amount: Number(r.amount) });
    byPayment.set(r.payment_id as string, list);
  }
  for (const p of payments) p.allocations = byPayment.get(p.id) ?? [];

  const paidMap = allocateCardPayments(splitSales, payments, { strict: settings.strictPayments });
  const liveBreakdown = liveBalances(splitSales, paidMap);
  const paidBySale = Object.fromEntries(paidMap);
  // Installment plans (tables arrive with migration_live_tracker_installments.sql; the rest of the tracker works without them).
  const plans: TrackerPlan[] = [];
  {
    const { planRows, installmentRows } = await plansP;
    for (const r of planRows) {
      plans.push({
        id: r.id as string,
        customerId: r.customer_id as string,
        saleId: r.sale_id as string,
        status: r.status as TrackerPlan["status"],
        requestedBy: r.requested_by as TrackerPlan["requestedBy"],
        note: (r.note as string | null) ?? null,
        declineReason: (r.decline_reason as string | null) ?? null,
        createdAt: r.created_at as string,
        installments: installmentRows
          .filter((i) => i.plan_id === r.id)
          .map((i) => ({ seq: Number(i.seq), dueDate: i.due_date as string, amount: Number(i.amount) }))
          .sort((a, b) => a.seq - b.seq),
      });
    }
  }
  // Cards that still owe money AND are being paid in parts: on an approved plan, or already partly paid. Used to ask
  // before such a card is shipped or handed over early (nothing is blocked).
  const planUnpaidBySale: Record<string, number> = {};
  const activePlanSales = new Set(plans.filter((p) => p.status === "ACTIVE").map((p) => p.saleId));
  for (const sale of sales) {
    const paid = paidBySale[sale.id] ?? 0;
    const left = Math.round((sale.amount - paid) * 100) / 100;
    if (left > 0 && (activePlanSales.has(sale.id) || paid > 0)) planUnpaidBySale[sale.id] = left;
  }

  // Payouts live in a table added later; if its migration hasn't run yet the rest of the tracker must still work.
  const payouts: TrackerPayout[] = (await payoutsP).map((r) => ({
    id: r.id as string,
    liveId: r.live_id as string,
    recipientTag: normalizeOwnerTag(r.recipient_tag as string | null),
    amount: Number(r.amount),
    paidOn: r.paid_on as string,
    note: (r.note as string | null) ?? null,
    cards: [],
  }));

  // Which cards each handover covers (table added later; handovers still work as plain amounts without it).
  if (payouts.length > 0) {
    const byPayout = new Map<string, TrackerPayout["cards"]>();
    for (const r of await payoutLinesP) {
      const list = byPayout.get(r.payout_id as string) ?? [];
      list.push({ saleId: (r.sale_id as string | null) ?? null, cardName: r.card_name as string, customerName: r.customer_name as string, amount: Number(r.amount) });
      byPayout.set(r.payout_id as string, list);
    }
    for (const p of payouts) p.cards = byPayout.get(p.id) ?? [];
  }

  const { claims: pendingClaims, cardRows: pendingCardRows } = await pendingProofsP;
  const liveOfSale = new Map(sales.map((x) => [x.id, x.liveId]));
  const pendingProofs: PendingProofInfo[] = pendingClaims.map((c) => {
    const saleIds = pendingCardRows.filter((r) => r.claim_id === c.id).map((r) => r.sale_id as string);
    return {
      id: c.id as string,
      customerId: c.customer_id as string,
      createdAt: c.created_at as string,
      cardsAmount: Number(c.cards_amount),
      saleIds,
      liveIds: [...new Set(saleIds.map((id) => liveOfSale.get(id)).filter((id): id is string => Boolean(id)))],
    };
  });

  return { settings, customers, lives, sales, payments, shipments, totalsByCustomer, liveBreakdown, paidBySale, payouts, plans, planUnpaidBySale, pendingProofs };
}
