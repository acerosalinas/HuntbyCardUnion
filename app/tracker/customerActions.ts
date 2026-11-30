"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTrackerAdmin } from "@/lib/tracker/auth";
import { islandGroupForRegion, REGIONS } from "@/lib/tracker/regions";
import { loadTrackerData } from "@/lib/tracker/data";
import { loadMarketplaceClaims } from "@/lib/tracker/marketplaceData";
import { marketplaceStatementItems } from "@/lib/tracker/marketplaceLink";
import { evaluatePlan } from "@/lib/tracker/installments";
import { manilaDay } from "@/lib/tracker/proofDays";
import { buildStatementText } from "@/lib/tracker/statement";
import { statementOrders } from "@/lib/tracker/statementOrders";
import { findBuyerIdsByAlias } from "@/lib/buyerAliasData";
import { refresh, text, parse, assertOwned, escapeLike } from "./trackerHelpers";

export interface CustomerInput {
  name: string;
  region: string;
  provinceCity: string;
  barangay: string;
  zip: string;
  street: string;
}

export async function saveCustomer(id: string, input: CustomerInput) {
  const admin = await requireTrackerAdmin();
  const v = parse(
    z.object({
      name: text(120).min(1, "Enter the customer's name."),
      region: z.string().refine((r) => r === "" || REGIONS.some((x) => x.value === r), "Pick a valid region."),
      provinceCity: text(120),
      barangay: text(120),
      zip: text(10).refine((z) => z === "" || /^\d{4}$/.test(z), "ZIP code must be 4 digits."),
      street: text(200),
    }),
    input,
  );
  const blank = (s: string) => (s === "" ? null : s);
  const { error } = await createAdminClient()
    .from("tracker_customers")
    .update({
      name: v.name,
      region: blank(v.region),
      province_city: blank(v.provinceCity),
      barangay: blank(v.barangay),
      zip: blank(v.zip),
      street: blank(v.street),
      island_group: islandGroupForRegion(v.region),
    })
    .eq("id", id)
    .eq("owner_id", admin.id);
  if (error) throw new Error(error.code === "23505" ? "You already have a customer with that name." : error.message);
  refresh();
}

/** Renames just the customer (address and everything else stay). Refusals come back as { error }. */
export async function renameCustomer(id: string, name: string): Promise<{ error?: string }> {
  try {
    const admin = await requireTrackerAdmin();
    const v = parse(z.object({ name: text(120).min(1, "Enter the customer's name.") }), { name });
    const { error } = await createAdminClient().from("tracker_customers").update({ name: v.name }).eq("id", id).eq("owner_id", admin.id);
    if (error) return { error: error.code === "23505" ? "You already have a customer with that name." : error.message };
    refresh();
    return {};
  } catch (err) {
    return { error: err instanceof Error && err.message ? err.message : "Couldn't rename the customer." };
  }
}

/** Search for the "link this customer to an account" box: by @handle, or by the sub username this admin gave an account. */
export async function findBuyers(query: string): Promise<{ id: string; handle: string; fullName: string; alias: string | null }[]> {
  const admin = await requireTrackerAdmin();
  const q = query.trim().replace(/^@/, "");
  if (q.length < 2) return [];
  const db = createAdminClient();
  const [{ data, error }, aliasIds] = await Promise.all([
    db.from("profiles").select("id, handle, full_name").ilike("handle", `%${escapeLike(q)}%`).limit(8),
    findBuyerIdsByAlias(admin.id, q),
  ]);
  if (error) throw new Error(error.message);
  const rows = [...(data ?? [])];
  const missing = aliasIds.filter((id) => !rows.some((r) => r.id === id));
  if (missing.length > 0) {
    const { data: more } = await db.from("profiles").select("id, handle, full_name").in("id", missing);
    rows.push(...(more ?? []));
  }
  const ids = rows.map((r) => r.id as string);
  const aliasById = new Map<string, string>();
  if (ids.length > 0) {
    const { data: aliases } = await db.from("buyer_aliases").select("buyer_id, alias").eq("admin_id", admin.id).in("buyer_id", ids);
    for (const a of aliases ?? []) aliasById.set(a.buyer_id as string, a.alias as string);
  }
  return rows.slice(0, 12).map((r) => ({ id: r.id as string, handle: r.handle as string, fullName: r.full_name as string, alias: aliasById.get(r.id as string) ?? null }));
}

/** Links a tracker customer to a marketplace account (or unlinks with null). One account can be linked to one customer. */
export async function linkCustomerBuyer(customerId: string, buyerId: string | null) {
  const admin = await requireTrackerAdmin();
  const v = parse(z.object({ customerId: z.string().uuid(), buyerId: z.string().uuid().nullable() }), { customerId, buyerId });
  const db = createAdminClient();
  await assertOwned(db, "tracker_customers", v.customerId, admin.id, "Customer");

  if (v.buyerId) {
    const { data: profile, error: profileError } = await db.from("profiles").select("id").eq("id", v.buyerId).maybeSingle();
    if (profileError) throw new Error(profileError.message);
    if (!profile) throw new Error("That account doesn't exist.");
  }

  const { error } = await db.from("tracker_customers").update({ buyer_id: v.buyerId }).eq("id", v.customerId).eq("owner_id", admin.id);
  if (error) {
    if (error.code === "23505") {
      const { data: other } = await db.from("tracker_customers").select("name").eq("owner_id", admin.id).eq("buyer_id", v.buyerId as string).maybeSingle();
      throw new Error(`That account is already linked to ${other?.name ?? "another customer"}. Unlink it there first.`);
    }
    throw new Error(error.message);
  }
  refresh();
}

/** One of the admin's own tracker customers, as offered when linking from Manage Admins > Buyers. */
export interface LinkTarget {
  id: string;
  name: string;
}

/** The calling admin's own tracker customers that have no account linked yet and whose name matches what was typed. Never throws. */
export async function findLinkTargets(query: string): Promise<LinkTarget[]> {
  try {
    const admin = await requireTrackerAdmin();
    const q = String(query ?? "").trim();
    if (q.length < 2) return [];
    const { data } = await createAdminClient()
      .from("tracker_customers")
      .select("id, name")
      .eq("owner_id", admin.id)
      .is("buyer_id", null)
      .ilike("name", `%${escapeLike(q)}%`)
      .order("name")
      .limit(8);
    return (data ?? []).map((r) => ({ id: r.id as string, name: r.name as string }));
  } catch {
    return [];
  }
}

/**
 * Links a customer account to one of the admin's tracker customers, or (customerId null) unlinks it, from the Buyers list.
 * Same rules as the Link/Unlink panel on a tracker customer: only the admin's own customers, one account per customer.
 * Returns { error } for refusals so the message survives production (thrown messages are hidden there).
 */
export async function setBuyerLink(buyerId: string, customerId: string | null): Promise<{ error?: string }> {
  try {
    const admin = await requireTrackerAdmin();
    const v = parse(z.object({ buyerId: z.string().uuid(), customerId: z.string().uuid().nullable() }), { buyerId, customerId });
    if (v.customerId) {
      await linkCustomerBuyer(v.customerId, v.buyerId);
    } else {
      const { error } = await createAdminClient().from("tracker_customers").update({ buyer_id: null }).eq("owner_id", admin.id).eq("buyer_id", v.buyerId);
      if (error) return { error: error.message };
      refresh();
    }
    revalidatePath("/admin/manage");
    return {};
  } catch (err) {
    return { error: err instanceof Error && err.message ? err.message : "Couldn't change the link." };
  }
}

/** Links several customers to the accounts the admin confirmed from the suggestions. Each goes through the same checks as a single link; failures are reported, the rest still link. */
export async function linkSuggested(pairs: { customerId: string; buyerId: string }[]): Promise<{ linked: string[]; firstError: string | null }> {
  await requireTrackerAdmin();
  const list = parse(z.array(z.object({ customerId: z.string().uuid(), buyerId: z.string().uuid() })).max(200), pairs);
  const linked: string[] = [];
  let firstError: string | null = null;
  for (const pair of list) {
    try {
      await linkCustomerBuyer(pair.customerId, pair.buyerId);
      linked.push(pair.customerId);
    } catch (err) {
      firstError ??= err instanceof Error ? err.message : "Couldn't link one of them.";
    }
  }
  return { linked, firstError };
}

/** Returns { error } when it can't be deleted - a thrown message is hidden in production (React #441), so expected refusals come back as a value. */
export async function deleteCustomer(id: string): Promise<{ error: string } | void> {
  const admin = await requireTrackerAdmin();
  const db = createAdminClient();
  await assertOwned(db, "tracker_customers", id, admin.id, "Customer");
  for (const table of ["tracker_sales", "tracker_payments", "tracker_shipments"]) {
    const { count, error } = await db.from(table).select("id", { count: "exact", head: true }).eq("customer_id", id).eq("owner_id", admin.id);
    if (error) throw new Error(error.message);
    if (count) return { error: "This customer has cards or payments recorded, so they can't be deleted. Remove their cards and payments first." };
  }
  const { error } = await db.from("tracker_customers").delete().eq("id", id).eq("owner_id", admin.id);
  if (error) throw new Error(error.message);
  refresh();
  // Leave from the server: the page the user is on (this customer's) no longer exists, so letting the
  // revalidation rebuild it fails ("An error occurred in the Server Components render", React #441).
  redirect("/tracker/customers");
}

/**
 * The text of a customer's FULL balance - their unpaid live cards and their unpaid marketplace orders added into one total, with the payment
 * instructions and QR links - for the one-tap copy on the Customers list. Shipping fees are left out, like the default on the customer's page.
 */
export async function fullBalanceText(customerId: string): Promise<{ text?: string; error?: string }> {
  try {
    const admin = await requireTrackerAdmin();
    const id = parse(z.string().uuid(), customerId);
    const data = await loadTrackerData(admin.id);
    const customer = data.customers.find((c) => c.id === id);
    if (!customer) return { error: "Customer not found." };

    const plans = data.plans.filter((p) => p.customerId === id);
    const today = manilaDay(new Date().toISOString());
    const paidOf = (saleId: string) => data.paidBySale[saleId] ?? 0;
    // Shipped / handed-over cards count as settled, so only the cards still pending go on it.
    const pendingCards = data.sales.filter((s) => s.customerId === id && s.shipmentId === null && s.distributedAt === null);
    const marketplace = customer.buyerId ? await loadMarketplaceClaims(createAdminClient(), admin.id, [customer.buyerId]) : [];

    const text = buildStatementText({
      customerName: customer.name,
      orders: statementOrders({
        lives: data.lives,
        pendingCards,
        paidOf,
        planFor: (saleId) => {
          const plan = plans.find((p) => p.saleId === saleId);
          if (plan?.status !== "ACTIVE") return null;
          const ev = evaluatePlan(plan.installments, paidOf(saleId), today);
          return { dueNow: ev.dueNow, next: ev.next ? { dueDate: ev.next.dueDate, amount: ev.next.amount } : null };
        },
      }),
      marketplace: marketplaceStatementItems(marketplace),
      includeShipping: false,
      shippingUnpaid: 0,
      awaitingShipCount: 0,
      shippingFee: null,
      islandGroup: customer.islandGroup,
      prepaidCredit: 0,
      address: null,
      showAddress: false,
      paymentInstructions: data.settings.paymentInstructions,
      qrLinks: [
        { label: "GCash", url: data.settings.gcashQrUrl ?? "" },
        { label: "Maribank", url: data.settings.maribankQrUrl ?? "" },
      ].filter((q) => q.url),
    });
    return { text };
  } catch (err) {
    console.error("[fullBalanceText]", err);
    return { error: err instanceof Error ? err.message : "Couldn't prepare the balance." };
  }
}
