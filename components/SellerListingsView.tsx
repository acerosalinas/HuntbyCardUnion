"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LayoutGrid, PackageX, Radio } from "lucide-react";
import { CardGrid } from "@/components/CardGrid";
import { Button } from "@/components/ui/Button";
import { useRestorableGrid } from "@/hooks/useRestorableGrid";
import { LiveModeStack } from "@/components/LiveModeStack";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useMarketplaceFilter } from "@/components/MarketplaceFilterProvider";
import { SortMenu } from "@/components/SortMenu";
import { matchesCardFilter, pinnedFirst, sortCards } from "@/lib/cardFilter";
import { FRANCHISES } from "@/lib/franchises";
import { cn } from "@/lib/utils";
import { CardItem } from "@/types/marketplace";

type View = "grid" | "live";

export function SellerListingsView({
  cards,
  liveModeSeconds,
  sellerTags,
  handle,
}: {
  cards: CardItem[];
  liveModeSeconds: number;
  /** seller_profiles.tags - the seller's own "what do I sell" declaration (set via the Franchise-slug dropdown in SellerProfileForm), used ahead of each card's own `franchise` column since older listings can predate that field being set. */
  sellerTags: string[];
  handle: string;
}) {
  const [view, setView] = useState<View>("grid");
  const { query: typedQuery, category, rarity, pokemonType, sort, setFranchiseScope } = useMarketplaceFilter();
  const query = useDebouncedValue(typedQuery, 200);

  // A seller's own page has no /[franchise] URL segment to read, so the
  // rarity dropdown's scope has to come from elsewhere. Prefer the seller's
  // own declared franchise tag(s) - reliable even for cards whose
  // individual `franchise` column was never set - and only fall back to
  // inferring from the cards themselves if the seller has no recognized tag.
  useEffect(() => {
    const tagFranchises = sellerTags.filter((t) => FRANCHISES.some((f) => f.slug === t));
    if (tagFranchises.length === 1) {
      setFranchiseScope(tagFranchises[0]);
      return;
    }
    const cardFranchises = new Set(cards.map((c) => c.franchise).filter((f): f is string => Boolean(f)));
    setFranchiseScope(cardFranchises.size === 1 ? [...cardFranchises][0] : null);
  }, [cards, sellerTags, setFranchiseScope]);

  // Sold-out listings live on their own archive page (see
  // app/sellers/[handle]/sold-out) instead of cluttering the storefront -
  // same reasoning as the main marketplace.
  const soldOutCount = useMemo(() => cards.filter((c) => c.status === "SOLD").length, [cards]);
  const filtered = useMemo(
    () =>
      pinnedFirst(
        sortCards(
          cards
            .filter((c) => c.status !== "SOLD")
            .filter((card) => matchesCardFilter(card, { query, category, rarity, pokemonType })),
          sort,
        ),
      ),
    [cards, query, category, rarity, pokemonType, sort],
  );
  const availableCards = filtered.filter((c) => c.status === "AVAILABLE");
  const { visible, hasMore, remaining, loadMore } = useRestorableGrid(filtered, `seller:${handle}|${query}|${category}|${rarity}|${pokemonType}|${sort}`);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-foreground">Listings</h2>
        <div className="flex gap-2">
          {soldOutCount > 0 && (
            <Link
              href={`/sellers/${handle}/sold-out`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-card-border px-3 py-1.5 text-sm font-medium text-foreground-muted transition-colors hover:border-gold/50 hover:text-foreground"
            >
              <PackageX size={14} />
              Sold Out ({soldOutCount})
            </Link>
          )}
          {([
            { key: "grid" as const, label: "Grid", icon: LayoutGrid },
            { key: "live" as const, label: "Live Mode", icon: Radio },
          ]).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                view === key
                  ? "border-gold bg-gold text-navy-950"
                  : "border-card-border text-foreground-muted hover:border-gold/50 hover:text-foreground",
              )}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === "grid" && (
        <div className="mb-4 flex justify-end">
          <SortMenu />
        </div>
      )}

      {view === "grid" ? (
        <>
          <CardGrid cards={visible} showPinned />
          {hasMore && (
            <div className="mt-6 flex justify-center">
              <Button variant="outline" onClick={loadMore}>
                Load more ({remaining} left)
              </Button>
            </div>
          )}
        </>
      ) : (
        <LiveModeStack cards={availableCards} intervalSeconds={liveModeSeconds} />
      )}
    </div>
  );
}
