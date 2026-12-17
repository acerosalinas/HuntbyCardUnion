import { SetupNotice } from "@/components/SetupNotice";
import { AppShell } from "@/components/shell/AppShell";
import { requireTrackerAdminOrRedirect } from "@/lib/tracker/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// A standalone workspace for live selling: deliberately NOT inside
// app/admin/(dashboard), so none of the marketplace admin chrome (metric
// cards, listing tabs) shows here. The site navbar/footer are hidden for
// /tracker too (see Navbar.tsx and ChromeGate in app/layout.tsx). Access is
// guarded by proxy.ts exactly like /admin, and again here.
export default async function TrackerLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return <SetupNotice />;
  }
  const admin = await requireTrackerAdminOrRedirect();

  // Badge counts for the menu, fetched together (they used to run one after another). Quietly 0 until their migrations have been run.
  const db = createAdminClient();
  const [{ count: planCount }, { count: proofCount }, { count: marketProofCount }] = await Promise.all([
    db.from("tracker_installment_plans").select("id", { count: "exact", head: true }).eq("owner_id", admin.id).eq("status", "REQUESTED"),
    db.from("tracker_payment_claims").select("id", { count: "exact", head: true }).eq("owner_id", admin.id).eq("status", "PENDING"),
    // Marketplace payment screenshots waiting on this seller.
    db.from("card_claims").select("id, cards!inner(admin_id)", { count: "exact", head: true }).eq("cards.admin_id", admin.id).eq("status", "PENDING").not("proof_path", "is", null),
  ]);

  return (
    <AppShell
      variant="tracker"
      email={admin.email}
      roleLabel={admin.role === "SUPER_ADMIN" ? "Super Admin" : "Admin"}
      badges={{ "/tracker/proofs": (proofCount ?? 0) + (marketProofCount ?? 0), "/tracker/plans": planCount ?? 0 }}
    >
      <div className="app-page">{children}</div>
    </AppShell>
  );
}
