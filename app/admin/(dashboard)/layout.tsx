import { AdminTabs } from "@/components/admin/AdminTabs";
import { trackersSharedWith } from "@/lib/tracker/sharedData";
import { AdminViewSwitch } from "@/components/admin/AdminViewSwitch";
import { MetricCards } from "@/components/admin/MetricCards";
import { PriceReviewBanner } from "@/components/admin/PriceReviewBanner";
import { SetupNotice } from "@/components/SetupNotice";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAdmin } from "@/lib/adminAuth";
import { seesAllStores } from "@/lib/adminView";
import { isPriceReviewStale } from "@/lib/priceReview";
import { canUseTracker } from "@/lib/tracker/accessList";

export const dynamic = "force-dynamic";

export default async function AdminDashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return <SetupNotice />;
  }

  const admin = await getCurrentAdmin();
  if (!admin) return null; // proxy.ts redirects before this can render

  const supabase = createAdminClient();
  const isSuper = admin.role === "SUPER_ADMIN";
  // A super admin sees only their own store unless they switch to "All stores" (see lib/adminView.ts).
  const allStores = await seesAllStores(admin);

  let cardsQuery = supabase.from("cards").select("status");
  if (!allStores) cardsQuery = cardsQuery.eq("admin_id", admin.id);

  // Pending/sold counts and sales value now live on card_claims (a card row
  // can have some units still available and others claimed at once), not on
  // cards.status - see supabase/schema.sql's card_claims table.
  let claimsQuery = supabase.from("card_claims").select("status, quantity, unit_price, cards!inner(admin_id)");
  if (!allStores) claimsQuery = claimsQuery.eq("cards.admin_id", admin.id);

  // cards!offers_card_id_fkey, not plain cards!inner - cards.holding_offer_id
  // (added by migration_offer_hold.sql) is a second FK between these two
  // tables, so PostgREST can no longer infer which relationship to embed
  // without this hint (it errors "more than one relationship was found",
  // which silently zeroed out this count since the error wasn't checked).
  let offersQuery = supabase.from("offers").select("status, cards!offers_card_id_fkey!inner(admin_id)");
  if (!allStores) offersQuery = offersQuery.eq("cards.admin_id", admin.id);

  const [{ data: cards }, { data: claims }, { data: offers }, { data: sellerProfile }] = await Promise.all([
    cardsQuery,
    claimsQuery,
    offersQuery,
    supabase.from("seller_profiles").select("price_reviewed_at").eq("admin_id", admin.id).maybeSingle(),
  ]);

  const sharedWithMe = (await trackersSharedWith(admin.id)).length > 0;
  const showPriceReviewBanner = !sellerProfile || isPriceReviewStale(sellerProfile.price_reviewed_at as string);

  const soldClaims = (claims ?? []).filter((c) => c.status === "SOLD");
  const pendingClaims = (claims ?? []).filter((c) => c.status === "PENDING");

  const metrics = {
    activeListings: (cards ?? []).filter((c) => c.status !== "SOLD").length,
    totalSalesValue: soldClaims.reduce((sum, c) => sum + Number(c.unit_price) * c.quantity, 0),
    pendingPayments: pendingClaims.length,
    openOffers: (offers ?? []).filter((o) => o.status === "PENDING").length,
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 sm:mb-4">
        <h1 className="text-xl font-bold sm:text-2xl">Admin Dashboard</h1>
        <span className="text-sm text-foreground-muted">
          {admin.email} · <span className="font-medium text-gold">{isSuper ? "Super Admin" : "Admin"}</span>
        </span>
      </div>
      {isSuper && (
        <div className="mb-3">
          <AdminViewSwitch allStores={allStores} />
        </div>
      )}
      <MetricCards metrics={metrics} />
      {showPriceReviewBanner && <PriceReviewBanner hasProfile={!!sellerProfile} />}
      <div className="mt-4 sm:mt-6">
        <AdminTabs isSuperAdmin={isSuper} showTracker={canUseTracker(admin)} showSharedSales={sharedWithMe} />
        {children}
      </div>
    </div>
  );
}
