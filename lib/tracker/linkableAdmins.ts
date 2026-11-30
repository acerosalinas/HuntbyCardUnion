import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { roleFromMetadata } from "@/lib/adminAuth";

export interface LinkableAdmin {
  id: string;
  email: string;
}

/** Admin accounts a tracker owner may link to one of their card owners (never themselves). */
export async function linkableAdmins(selfId: string): Promise<LinkableAdmin[]> {
  const { data, error } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) return [];
  return data.users
    .filter((u) => u.id !== selfId && roleFromMetadata(u.app_metadata) !== null && u.email)
    .map((u) => ({ id: u.id, email: u.email as string }))
    .sort((a, b) => a.email.localeCompare(b.email));
}
