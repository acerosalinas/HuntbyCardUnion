import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Which store a row belongs to, for the Super Admin's "All stores" lists. `mine` marks the viewer's own store. */
export interface StoreLabel {
  name: string;
  mine: boolean;
}

/**
 * Looks up the store name (the seller's public display name) for each admin id. Only called when a Super Admin is viewing
 * "All stores": an admin who sees just their own store never needs the label. Falls back to the seller handle, then to a
 * plain "Unnamed store", so every row always says whose it is.
 */
export async function loadStoreLabels(supabase: SupabaseClient, adminIds: (string | null | undefined)[], viewerId: string): Promise<Map<string, StoreLabel>> {
  const ids = [...new Set(adminIds.filter((id): id is string => Boolean(id)))];
  const labels = new Map<string, StoreLabel>();
  if (ids.length === 0) return labels;
  const { data } = await supabase.from("seller_profiles").select("admin_id, display_name, handle").in("admin_id", ids);
  for (const row of (data ?? []) as { admin_id: string; display_name: string | null; handle: string | null }[]) {
    labels.set(row.admin_id, { name: row.display_name || (row.handle ? `@${row.handle}` : "Unnamed store"), mine: row.admin_id === viewerId });
  }
  for (const id of ids) if (!labels.has(id)) labels.set(id, { name: id === viewerId ? "Your store" : "Unnamed store", mine: id === viewerId });
  return labels;
}

/** The label for one row, or null outside "All stores" so nothing extra is shown. */
export function storeFor(labels: Map<string, StoreLabel> | null, adminId: string | null | undefined): StoreLabel | null {
  if (!labels || !adminId) return null;
  return labels.get(adminId) ?? null;
}
