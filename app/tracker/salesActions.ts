"use server";

import type { CatalogCard } from "@/lib/pokemonCatalog";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTrackerAdmin } from "@/lib/tracker/auth";
import { sellerFranchise } from "@/lib/sellerFranchise";
import { afterOneSold, listingNote } from "@/lib/tracker/listingStock";
import { revalidateAdmin } from "@/app/admin/actionHelpers";
import { queryOnePieceCatalog, queryOnePieceNumber } from "@/lib/onepieceCatalogQuery";
import { normalizeOwnerTag } from "@/lib/tracker/split";
import { MAX_CARDS } from "@/lib/tracker/groupEntry";
import { queryCatalog, queryPokemonNumber } from "@/lib/pokemonCatalogQuery";
import { CARD_CODE } from "@/lib/tracker/cardNumber";
import { Lang, resolveNumber } from "@/lib/tracker/numberLookup";
import { CardInsight, summarizeHistory } from "@/lib/tracker/wanted";
import { refresh, money, text, parse, assertOwned, findOrCreateCustomer } from "./trackerHelpers";

export async function createLive(title: string, liveDate: string): Promise<string> {
  const admin = await requireTrackerAdmin();
  const input = parse(
    z.object({ title: text(120).min(1, "Enter a title for the live."), liveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.") }),
    { title, liveDate },
  );
  const { data, error } = await createAdminClient()
    .from("tracker_lives")
    .insert({ owner_id: admin.id, title: input.title, live_date: input.liveDate })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Couldn't create the live.");
  refresh();
  return data.id as string;
}

export async function updateLive(liveId: string, title: string, liveDate: string) {
  const admin = await requireTrackerAdmin();
  const v = parse(
    z.object({ id: z.string().uuid(), title: text(120).min(1, "Enter a title for the live."), liveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.") }),
    { id: liveId, title, liveDate },
  );
  const { error } = await createAdminClient()
    .from("tracker_lives")
    .update({ title: v.title, live_date: v.liveDate })
    .eq("id", v.id)
    .eq("owner_id", admin.id);
  if (error) throw new Error(error.message);
  refresh();
}

/** Deletes a live together with every card entered in it. Customers and payments are untouched (balances simply drop by the removed cards). Blocked while any of its cards has shipped. */
export async function deleteLive(liveId: string): Promise<{ error: string } | void> {
  const admin = await requireTrackerAdmin();
  const id = parse(z.string().uuid(), liveId);
  const db = createAdminClient();
  await assertOwned(db, "tracker_lives", id, admin.id, "Live");

  const { count: shipped, error: shippedError } = await db
    .from("tracker_sales")
    .select("id", { count: "exact", head: true })
    .eq("live_id", id)
    .eq("owner_id", admin.id)
    .not("shipment_id", "is", null);
  if (shippedError) throw new Error(shippedError.message);
  const { count: payoutCount, error: payoutError } = await db
    .from("tracker_payouts")
    .select("id", { count: "exact", head: true })
    .eq("live_id", id)
    .eq("owner_id", admin.id);
  if (payoutError && !/tracker_payouts|schema cache|does not exist/i.test(payoutError.message)) throw new Error(payoutError.message);
  if (payoutCount) {
    return { error: "Payments were already distributed to owners for this live. Undo those on the Dashboard first." };
  }
  if (shipped) {
    return {
      error:
      shipped + " card" + (shipped === 1 ? " in this live is" : "s in this live are") + " already marked shipped. Undo those shipments first (open the customer and press Undo under Parcels shipped).",
    };
  }

  const { error: salesError } = await db.from("tracker_sales").delete().eq("live_id", id).eq("owner_id", admin.id);
  if (salesError) throw new Error(salesError.message);
  const { error } = await db.from("tracker_lives").delete().eq("id", id).eq("owner_id", admin.id);
  if (error) throw new Error(error.message);
  refresh();
}

export async function addSale(input: {
  liveId: string;
  customerName: string;
  cardName: string;
  amount: number;
  forShipping: boolean;
  ownerTag?: string | null;
  /** The catalog card the name was picked from, if it was. */
  catalogCardId?: string | null;
  /** One of the seller's own marketplace listings of this card: take one off it, because the card was just sold here. */
  takeFromListingId?: string | null;
}): Promise<{ customerId: string; newCustomer: boolean; listingNote?: string }> {
  const admin = await requireTrackerAdmin();
  const v = parse(
    z.object({
      liveId: z.string().uuid("Pick a live first."),
      customerName: text(120).min(1, "Enter the customer's name."),
      cardName: text(200).min(1, "Enter the card name."),
      amount: money,
      forShipping: z.boolean(),
      ownerTag: z.string().trim().max(8).nullish(),
      catalogCardId: z.string().trim().max(60).nullish(),
      takeFromListingId: z.string().uuid().nullish(),
    }),
    input,
  );
  const db = createAdminClient();
  await assertOwned(db, "tracker_lives", v.liveId, admin.id, "Live");

  await assertOwnersOn(db, admin.id, [v.ownerTag]);

  const customer = await findOrCreateCustomer(db, admin.id, v.customerName);

  const { error } = await db.from("tracker_sales").insert({
    owner_id: admin.id,
    customer_id: customer.id,
    live_id: v.liveId,
    card_name: v.cardName,
    amount: v.amount,
    for_shipping: v.forShipping,
    owner_tag: normalizeOwnerTag(v.ownerTag),
    // Only sent when a catalog card was picked, so typed names keep working before the catalog migration is run.
    ...(v.catalogCardId ? { catalog_card_id: v.catalogCardId } : {}),
  });
  if (error) throw new Error(error.message);

  // The card was sold in the live: optionally take one off the seller's own marketplace listing of it. The sale above is already saved,
  // so this never fails the sale - if the listing can't be changed the seller is simply told why.
  let note: string | undefined;
  if (v.takeFromListingId) note = await takeOneOffListing(db, admin.id, v.takeFromListingId);
  refresh();
  return { customerId: customer.id, newCustomer: customer.created, ...(note ? { listingNote: note } : {}) };
}

/** A switched-off owner can't be given new cards (the screen doesn't offer them; this is the backstop). */
async function assertOwnersOn(db: ReturnType<typeof createAdminClient>, adminId: string, ownerTags: (string | null | undefined)[]) {
  const tags = ownerTags.map((t) => normalizeOwnerTag(t)).filter(Boolean);
  if (tags.length === 0) return;
  const { data: st } = await db.from("tracker_settings").select("owner_labels").eq("owner_id", adminId).maybeSingle();
  const labels = (Array.isArray(st?.owner_labels) ? st.owner_labels : []) as { code?: string; active?: boolean }[];
  if (labels.some((l) => l.active === false && tags.includes(normalizeOwnerTag(l.code)))) throw new Error("That owner is switched off in Settings.");
}

/** Several cards for one customer in one go (the camera list). One insert, so either every card is saved or none is. */
export async function addSales(input: {
  liveId: string;
  customerName: string;
  forShipping: boolean;
  rows: { cardName: string; amount: number; ownerTag: string; catalogCardId?: string | null }[];
}): Promise<{ customerId: string; newCustomer: boolean }> {
  const admin = await requireTrackerAdmin();
  const v = parse(
    z.object({
      liveId: z.string().uuid("Pick a live first."),
      customerName: text(120).min(1, "Enter the customer's name."),
      forShipping: z.boolean(),
      rows: z
        .array(
          z.object({
            cardName: text(200).min(1, "Enter the card name."),
            amount: money,
            ownerTag: z.string().trim().min(1, "Choose who owns each card.").max(8),
            catalogCardId: z.string().trim().max(60).nullish(),
          }),
        )
        .min(1, "Add at least one card.")
        .max(MAX_CARDS, `Add at most ${MAX_CARDS} cards at a time.`),
    }),
    input,
  );
  const db = createAdminClient();
  await assertOwned(db, "tracker_lives", v.liveId, admin.id, "Live");
  await assertOwnersOn(db, admin.id, v.rows.map((r) => r.ownerTag));

  const customer = await findOrCreateCustomer(db, admin.id, v.customerName);
  // One insert would give every row the same created_at, and payments cover the oldest card first: step 1 ms per row to keep the typed order.
  const now = Date.now();
  const { error } = await db.from("tracker_sales").insert(
    v.rows.map((r, i) => ({
      created_at: new Date(now + i).toISOString(),
      owner_id: admin.id,
      customer_id: customer.id,
      live_id: v.liveId,
      card_name: r.cardName,
      amount: r.amount,
      for_shipping: v.forShipping,
      owner_tag: normalizeOwnerTag(r.ownerTag),
      ...(r.catalogCardId ? { catalog_card_id: r.catalogCardId } : {}),
    })),
  );
  if (error) throw new Error(error.message);
  refresh();
  return { customerId: customer.id, newCustomer: customer.created };
}

/** One unit off the seller's own available listing, guarded so a buyer reserving it at the same moment can't be oversold. Returns the message to show. */
async function takeOneOffListing(db: ReturnType<typeof createAdminClient>, adminId: string, cardId: string): Promise<string> {
  const { data: card } = await db.from("cards").select("id, title, status, quantity_available, admin_id").eq("id", cardId).eq("admin_id", adminId).maybeSingle();
  if (!card) return "Marketplace listing not changed: it no longer exists.";
  const next = card.status === "AVAILABLE" ? afterOneSold(Number(card.quantity_available)) : null;
  if (!next) return `Marketplace listing not changed: "${card.title}" has no stock left to take.`;
  const { data: updated, error } = await db
    .from("cards")
    .update({ quantity_available: next.available, status: next.status })
    .eq("id", card.id)
    .eq("admin_id", adminId)
    .eq("status", "AVAILABLE")
    .eq("quantity_available", card.quantity_available)
    .select("id");
  if (error || !updated || updated.length === 0) return `Marketplace listing not changed: "${card.title}" was just updated by someone else - check it in Inventory.`;
  revalidateAdmin();
  return listingNote(card.title as string, next);
}

/** Cards matching what's typed in the card box (name, set or number), best matches first - from the franchise the seller sells (One Piece sellers get One Piece cards, English or Japanese). Never throws. */
export async function searchCatalog(query: string): Promise<{ cards: CatalogCard[]; error?: string }> {
  const admin = await requireTrackerAdmin();
  return (await sellerFranchise(admin.id)) === "one-piece" ? queryOnePieceCatalog(query) : queryCatalog(query);
}

/** The catalog cards each collector number read off a photo can be, in the seller's franchise. Only the numbers are sent, never the photo. */
export async function lookupCardNumbers(codes: string[], lang: Lang): Promise<{ results: { cards: CatalogCard[]; autoFill: boolean; note: string | null }[]; error?: string }> {
  const admin = await requireTrackerAdmin();
  const v = parse(z.object({ codes: z.array(z.string().regex(CARD_CODE)).max(MAX_CARDS), lang: z.enum(["en", "ja"]) }), { codes, lang });
  const query = (await sellerFranchise(admin.id)) === "one-piece" ? queryOnePieceNumber : queryPokemonNumber;
  try {
    const results = [];
    // A few at a time, so a long list doesn't open hundreds of requests at once.
    for (let i = 0; i < v.codes.length; i += 8) results.push(...(await Promise.all(v.codes.slice(i, i + 8).map((code) => resolveNumber(v.lang, (l) => query(code, l))))));
    return { results };
  } catch {
    return { results: [], error: "Couldn't look the numbers up in the catalog. Search for the cards by name instead." };
  }
}

export async function updateSale(id: string, input: { cardName: string; amount: number; forShipping: boolean; customerName?: string }) {
  const admin = await requireTrackerAdmin();
  const v = parse(
    z.object({ cardName: text(200).min(1, "Enter the card name."), amount: money, forShipping: z.boolean(), customerName: text(120).min(1, "Enter the customer's name.").optional() }),
    input,
  );
  const db = createAdminClient();
  const { data: sale, error: findError } = await db
    .from("tracker_sales")
    .select("shipment_id, for_shipping, customer_id")
    .eq("id", id)
    .eq("owner_id", admin.id)
    .maybeSingle();
  if (findError) throw new Error(findError.message);
  if (!sale) throw new Error("Card not found.");
  if (sale.shipment_id && v.forShipping !== sale.for_shipping) {
    throw new Error("This card is already shipped - undo the shipment before changing its shipping flag.");
  }
  // Moving a card to a different customer (a typo in the name): allowed only before it has shipped, since a parcel belongs to one customer.
  let customerId = sale.customer_id as string;
  if (v.customerName) {
    const target = await findOrCreateCustomer(db, admin.id, v.customerName);
    if (target.id !== customerId) {
      if (sale.shipment_id) throw new Error("This card is already shipped - undo the shipment before moving it to another customer.");
      customerId = target.id;
    }
  }
  const { error } = await db
    .from("tracker_sales")
    .update({ card_name: v.cardName, amount: v.amount, for_shipping: v.forShipping, customer_id: customerId })
    .eq("id", id)
    .eq("owner_id", admin.id);
  if (error) throw new Error(error.message);
  refresh();
}

export async function setSalesForShipping(ids: string[], forShipping: boolean) {
  const admin = await requireTrackerAdmin();
  const v = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(500), forShipping: z.boolean() }), { ids, forShipping });
  const { error } = await createAdminClient()
    .from("tracker_sales")
    // A card that is going to be shipped can't also be "distributed", so flagging it for shipping clears that.
    .update(v.forShipping ? { for_shipping: true, distributed_at: null } : { for_shipping: false })
    .in("id", v.ids)
    .eq("owner_id", admin.id)
    .is("shipment_id", null);
  if (error) throw new Error(error.message);
  refresh();
}

/** Marks cards handed over (or undoes it). Only for cards NOT flagged for shipping - those are completed by a shipment instead. */
export async function setSalesDistributed(ids: string[], distributed: boolean) {
  const admin = await requireTrackerAdmin();
  const v = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(500), distributed: z.boolean() }), { ids, distributed });
  const { error } = await createAdminClient()
    .from("tracker_sales")
    .update({ distributed_at: v.distributed ? new Date().toISOString() : null })
    .in("id", v.ids)
    .eq("owner_id", admin.id)
    .eq("for_shipping", false);
  if (error) throw new Error(error.message);
  refresh();
}

export async function setSalesOwner(ids: string[], ownerTag: string | null) {
  const admin = await requireTrackerAdmin();
  const v = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(500), ownerTag: z.string().trim().max(8).nullable() }), { ids, ownerTag });
  const { error } = await createAdminClient()
    .from("tracker_sales")
    .update({ owner_tag: normalizeOwnerTag(v.ownerTag) })
    .in("id", v.ids)
    .eq("owner_id", admin.id);
  if (error) throw new Error(error.message);
  refresh();
}

export async function deleteSale(id: string) {
  const admin = await requireTrackerAdmin();
  const db = createAdminClient();
  const { data: sale } = await db.from("tracker_sales").select("shipment_id").eq("id", id).eq("owner_id", admin.id).maybeSingle();
  if (!sale) throw new Error("Card not found.");
  if (sale.shipment_id) throw new Error("This card is already shipped - undo the shipment first.");
  const { error } = await db.from("tracker_sales").delete().eq("id", id).eq("owner_id", admin.id);
  if (error) throw new Error(error.message);
  refresh();
}

/**
 * What a catalog card has sold for across this owner's lives, and what it is listed for on the marketplace.
 * Null when there is neither (or the columns are not there yet).
 */
export async function cardHistory(catalogCardId: string): Promise<CardInsight | null> {
  const admin = await requireTrackerAdmin();
  const id = parse(z.string().trim().min(1).max(60), catalogCardId);
  const db = createAdminClient();
  const [sold, listings, mineRes] = await Promise.all([
    db.from("tracker_sales").select("amount, created_at").eq("owner_id", admin.id).eq("catalog_card_id", id).order("created_at", { ascending: false }).limit(200),
    db.from("cards").select("price").eq("catalog_card_id", id).eq("status", "AVAILABLE").gt("quantity_available", 0).limit(200),
    db.from("cards").select("id, title, price, quantity_available").eq("admin_id", admin.id).eq("catalog_card_id", id).eq("status", "AVAILABLE").gt("quantity_available", 0).order("price").limit(10),
  ]);
  const mine = !mineRes.error && mineRes.data ? mineRes.data.map((r) => ({ id: r.id as string, title: r.title as string, price: Number(r.price), available: Number(r.quantity_available) })) : [];
  const sales = !sold.error && sold.data ? summarizeHistory(sold.data.map((r) => ({ amount: Number(r.amount), date: r.created_at as string }))) : null;
  const prices = !listings.error && listings.data ? listings.data.map((r) => Number(r.price)).filter((n) => n > 0) : [];
  const listed = prices.length > 0 ? { count: prices.length, lowest: Math.min(...prices) } : null;
  return sales || listed || mine.length > 0 ? { sales, listed, mine } : null;
}
