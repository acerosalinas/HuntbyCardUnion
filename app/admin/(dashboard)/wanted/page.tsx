import { WantedCardsView } from "@/components/admin/WantedCardsView";
import { seesAllStores } from "@/lib/adminView";
import { loadStoreLabels, storeFor } from "@/lib/storeLabels";
import { loadAliasInfo } from "@/lib/buyerAliasData";
import { WishlistedCardsView, WishlistedItem } from "@/components/admin/WishlistedCardsView";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/adminAuth";
import { loadHuntSellers } from "@/lib/huntSellers";
import { WantedCardRow, wantedCardFromRow } from "@/types/marketplace";

export default async function AdminWantedPage() {
  const admin = await requireAdmin();
  const supabase = createAdminClient();

  // A "can't find it" request is addressed to one seller (the buyer picks who should hunt for it), so each admin sees the requests sent to them.
  // Requests made before sellers could be chosen belong to the shop owner(s). A super admin sees every store's after switching to "All stores".
  const allStores = await seesAllStores(admin);
  const wantedPromise = (async () => {
    const all = () => supabase.from("wanted_cards").select("*").order("created_at", { ascending: false });
    if (allStores) return all();
    const isOwner = (await loadHuntSellers(supabase)).some((s) => s.id === admin.id);
    const mine = await all().or(isOwner ? `seller_id.eq.${admin.id},seller_id.is.null` : `seller_id.eq.${admin.id}`);
    // Without the seller migration there is no seller_id column yet: keep the old shared list rather than an error.
    if (mine.error && /seller_id|schema cache|does not exist/i.test(mine.error.message)) return all();
    return mine;
  })();

  // Hearted listings ARE tied to a seller (the card's owner), so everyone sees the ones on their own
  // listings; a super admin sees every store's only after switching the dashboard to "All stores".
  let wishlistQuery = supabase
    .from("wishlists")
    .select("id, buyer_id, card_id, status, created_at, cards!inner(title, images, list_price, status, admin_id)")
    .order("created_at", { ascending: false })
    .limit(300);
  if (!allStores) wishlistQuery = wishlistQuery.eq("cards.admin_id", admin.id);
  const [{ data }, { data: wishRows, error: wishError }] = await Promise.all([wantedPromise, wishlistQuery]);
  const wanted = ((data as WantedCardRow[] | null) ?? []).map(wantedCardFromRow);

  let items: WishlistedItem[] = [];
  let wishlistNote: string | null = null;
  if (wishError) {
    // The status column arrives with migration_wishlist_admin.sql.
    wishlistNote = /status|schema cache|does not exist/i.test(wishError.message)
      ? "Wishlisted cards will show here once supabase/migration_wishlist_admin.sql has been run."
      : wishError.message;
  } else {
    const rows = (wishRows ?? []) as unknown as {
      id: string;
      buyer_id: string;
      card_id: string;
      status: "OPEN" | "FULFILLED" | "CLOSED";
      created_at: string;
      cards: { title: string; images: string[] | null; list_price: number; status: string; admin_id: string | null } | { title: string; images: string[] | null; list_price: number; status: string; admin_id: string | null }[];
    }[];
    const buyerIds = [...new Set(rows.map((r) => r.buyer_id))];
    const { data: profiles } = buyerIds.length ? await supabase.from("profiles").select("id, handle").in("id", buyerIds) : { data: [] as { id: string; handle: string }[] };
    const handleById = new Map((profiles ?? []).map((p) => [p.id as string, p.handle as string]));
    const storeLabels = allStores ? await loadStoreLabels(supabase, rows.map((r) => (Array.isArray(r.cards) ? r.cards[0] : r.cards)?.admin_id), admin.id) : null;
    items = rows.map((r) => {
      const card = Array.isArray(r.cards) ? r.cards[0] : r.cards;
      return {
        id: r.id,
        cardId: r.card_id,
        cardTitle: card?.title ?? "Card",
        store: storeFor(storeLabels, card?.admin_id),
        images: card?.images ?? [],
        price: Number(card?.list_price ?? 0),
        cardStatus: card?.status ?? "",
        buyerHandle: handleById.get(r.buyer_id) ?? "buyer",
        createdAt: r.created_at,
        status: r.status,
      };
    });
  }

  const aliases = await loadAliasInfo(admin.id, [...wanted.map((w) => w.buyerHandle), ...items.map((i) => i.buyerHandle)]);
  return (
    <>
      <WantedCardsView wanted={wanted} aliases={aliases} />
      {wishlistNote ? <p className="mt-8 rounded-2xl border border-dashed border-card-border p-6 text-center text-sm text-foreground-muted">{wishlistNote}</p> : <WishlistedCardsView items={items} aliases={aliases} />}
    </>
  );
}
