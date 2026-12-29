import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { wishlistRecipients } from "@/lib/wishlistNotify";

export interface HuntSeller {
  id: string;
  name: string;
}

/**
 * The sellers a buyer can ask to hunt for a card. For now that is only the shop owner(s) - the admin accounts named in
 * WISHLIST_NOTIFY_EMAILS - so every request goes to them. To open it to more sellers later, change just this function.
 */
export async function loadHuntSellers(db: ReturnType<typeof createAdminClient>): Promise<HuntSeller[]> {
  const { adminIds } = await wishlistRecipients(db);
  if (adminIds.length === 0) return [];
  const { data } = await db.from("seller_profiles").select("admin_id, display_name").in("admin_id", adminIds);
  const nameById = new Map((data ?? []).map((r) => [r.admin_id as string, ((r.display_name as string | null) ?? "").trim()]));
  return adminIds.map((id) => ({ id, name: nameById.get(id) || "Card Union" }));
}
