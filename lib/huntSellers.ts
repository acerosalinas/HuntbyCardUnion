import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { wishlistRecipients } from "@/lib/wishlistNotify";

export interface HuntSeller {
  id: string;
  name: string;
}

type Db = ReturnType<typeof createAdminClient>;

/** The shop owner(s): the admin accounts named in WISHLIST_NOTIFY_EMAILS. Requests made before sellers could be chosen belong to them. */
export async function loadHuntOwnerIds(db: Db): Promise<string[]> {
  return (await wishlistRecipients(db)).adminIds;
}

/**
 * The sellers a buyer can ask to hunt for a card: every active store, with the shop owner's first (it is the default choice).
 * To limit it to some stores later, change just this function.
 */
export async function loadHuntSellers(db: Db): Promise<HuntSeller[]> {
  const [ownerIds, withActive] = await Promise.all([loadHuntOwnerIds(db), db.from("seller_profiles").select("admin_id, display_name, active")]);
  // A deactivated store is left out and comes back the moment it is reactivated (this is read fresh every time the form opens).
  // `active` has its own migration: without it every store counts as active.
  const { data } = withActive.error ? await db.from("seller_profiles").select("admin_id, display_name") : withActive;
  const sellers: HuntSeller[] = ((data ?? []) as { admin_id: string | null; display_name: string | null; active?: boolean | null }[])
    .filter((r) => typeof r.admin_id === "string" && r.admin_id && r.active !== false)
    .map((r) => ({ id: r.admin_id as string, name: ((r.display_name as string | null) ?? "").trim() || "Card Union" }));
  const rank = (s: HuntSeller) => (ownerIds.includes(s.id) ? 0 : 1);
  return sellers.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
