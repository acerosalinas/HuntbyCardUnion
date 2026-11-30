import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadTrackerData, parseOwnerLabels } from "./data";
import { sharedSalesFor, SharedLive } from "./sharedSales";

export interface SharedTracker {
  /** The tracker's owner (the Super Admin or admin who shares it), by display name. */
  sharedBy: string;
  /** The owner name this admin was linked to (e.g. "Shane"). */
  ownerName: string;
  lives: SharedLive[];
}

/** Which trackers have linked this admin to one of their card owners: [{ ownerId, code, name }]. Empty when none (or on a query hiccup). */
export async function trackersSharedWith(adminId: string): Promise<{ trackerOwnerId: string; code: string; name: string; consignment: boolean }[]> {
  const db = createAdminClient();
  const { data, error } = await db.from("tracker_settings").select("owner_id, owner_labels").filter("owner_labels", "cs", JSON.stringify([{ adminId }]));
  if (error || !data) return [];
  return data.flatMap((row) =>
    parseOwnerLabels(row.owner_labels)
      .filter((l) => l.adminId === adminId)
      .map((l) => ({ trackerOwnerId: row.owner_id as string, code: l.code, name: l.name, consignment: l.consignment === true })),
  );
}

/** The read-only view for a linked admin: only the cards tagged to them, with paid status. Scoped by the link, never by anything the browser sends. */
export async function loadSharedTrackers(adminId: string): Promise<SharedTracker[]> {
  const links = await trackersSharedWith(adminId);
  const db = createAdminClient();
  const out: SharedTracker[] = [];
  for (const link of links) {
    const data = await loadTrackerData(link.trackerOwnerId);
    const customers = new Map(data.customers.map((c) => [c.id, c.name]));
    const { data: shop } = await db.from("seller_profiles").select("display_name").eq("admin_id", link.trackerOwnerId).maybeSingle();
    out.push({
      sharedBy: (shop?.display_name as string | undefined)?.trim() || "a Live Tracker",
      ownerName: link.name,
      lives: sharedSalesFor(link.code, data.sales, data.lives, (id) => customers.get(id) ?? "Customer", (id) => data.paidBySale[id] ?? 0, link.consignment),
    });
  }
  return out;
}
