"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Banknote, CheckCircle2, Heart, Hourglass, ImageOff, Lock, Minus, PackageCheck, Plus, ShoppingCart, Store, Truck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { StatusBadge } from "@/components/StatusBadge";
import { ConditionBadges } from "@/components/ConditionBadges";
import { RarityBadge } from "@/components/RarityBadge";
import { SealedTypeBadge } from "@/components/SealedTypeBadge";
import { MysteryPackBadge } from "@/components/MysteryPackBadge";
import { MysteryPackPicker } from "@/components/MysteryPackPicker";
import { OfferModal } from "@/components/OfferModal";
import { Input } from "@/components/ui/Input";
import { useCart } from "@/components/CartProvider";
import { useBuyerIdentity } from "@/components/BuyerIdentityProvider";
import { useRealtimeCard } from "@/hooks/useRealtimeCard";
import { useCardQueue } from "@/hooks/useCardQueue";
import { useMyClaims } from "@/hooks/useMyClaims";
import { useMyOffer } from "@/hooks/useMyOffer";
import { useWishlist } from "@/hooks/useWishlist";
import { useNegotiatingCardIds } from "@/hooks/useNegotiatingCardIds";
import { useCountdown } from "@/hooks/useCountdown";
import { cn, formatCountdown, formatCurrency, hasKnownSet } from "@/lib/utils";
import { weekdayLabel } from "@/lib/codSchedule";
import { createClient } from "@/lib/supabase/client";
import { CardItem, FulfillmentMethod, PaymentMethod, SellerProfile } from "@/types/marketplace";

export function CardDetail({
  initialCard,
  initialSellerProfile,
}: {
  initialCard: CardItem;
  initialSellerProfile?: SellerProfile | null;
}) {
  const router = useRouter();
  // Whether there's an actual previous page in this tab to go back to. Starts
  // false (matching the server-rendered state, so hydration can't mismatch)
  // and flips true right after mount if so - in practice that happens well
  // before anyone can click. Without this, "Back" always went to a fixed
  // marketplace/franchise page regardless of where the buyer actually came
  // from (Wishlist, a seller's storefront, the Sold Out archive, a search
  // result) - confusing when that's not where they expected to land, and
  // wrong on the Sold Out page in particular, since that page's cards are
  // deliberately excluded from the marketplace this fell back to.
  const [canGoBack, setCanGoBack] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a real browser API (history length) that doesn't exist during SSR, not synchronizing render state
    setCanGoBack(window.history.length > 1);
  }, []);

  const card = useRealtimeCard(initialCard);
  const queue = useCardQueue(card.id);
  const myClaims = useMyClaims(card.id);
  const myOffer = useMyOffer(card.id);
  const negotiatingCardIds = useNegotiatingCardIds();
  const isNegotiating = negotiatingCardIds.has(card.id);
  const { isInCart, addToCart, removeFromCart } = useCart();
  const { buyer } = useBuyerIdentity();
  const { isWishlisted, toggle: toggleWishlist } = useWishlist();
  const wishlisted = isWishlisted(card.id);
  const [activeImage, setActiveImage] = useState(0);
  const [offerOpen, setOfferOpen] = useState(false);
  const [addedNotice, setAddedNotice] = useState(false);
  const [qty, setQty] = useState(1);
  const [fulfillmentMethod, setFulfillmentMethod] = useState<FulfillmentMethod>("SHIP");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("PREPAID");
  const codAvailable = Boolean(initialSellerProfile?.codEnabled);

  // Fun Mystery Pack: numbered packs, the buyer picks one. Which numbers are taken is read from the server (numbers only, never who
  // took them) and refreshed whenever the listing's stock changes; place_order re-checks the pick atomically at checkout.
  const isMystery = card.productType === "MYSTERY";
  const [pack, setPack] = useState<number | null>(null);
  const [takenPacks, setTakenPacks] = useState<number[]>([]);
  useEffect(() => {
    if (!isMystery) return;
    let cancelled = false;
    createClient()
      .rpc("taken_pack_numbers", { p_card_id: card.id })
      .then(({ data }) => {
        if (!cancelled && Array.isArray(data)) setTakenPacks(data.map(Number));
      });
    return () => {
      cancelled = true;
    };
  }, [isMystery, card.id, card.quantityAvailable]);
  const pickedPack = pack !== null && !takenPacks.includes(pack) ? pack : null;

  // An open offer (PENDING/COUNTERED/ACCEPTED - see useMyOffer) blocks a
  // new one (submit_offer's own duplicate guard) and drives the status
  // note below pointing to My Dibs. PENDING also blocks the normal Add to
  // Cart button below - the seller hasn't responded to the offer yet, so
  // buying at full price out from under their own pending negotiation would
  // be confusing. COUNTERED does not block it: the seller already
  // responded, the ball's in the buyer's court, and place_order
  // auto-supersedes their own stale offer the moment they buy normally
  // instead of answering it. ACCEPTED also blocks it - buying at the full
  // listed price there would forfeit the discount they already secured,
  // which is only available via My Dibs.
  const hasOpenOffer = myOffer !== null;
  const offerPending = myOffer?.status === "PENDING";
  const offerCountered = myOffer?.status === "COUNTERED";
  const offerAccepted = myOffer?.status === "ACCEPTED";

  // A card with an open offer is held exclusively for that offer's buyer
  // (see migration_offer_hold.sql) - nobody else can offer on or buy it
  // until the seller responds or their configured hold window lapses
  // (seller_profiles.offer_hold_hours, default 24 - see
  // migration_offer_hold_per_seller.sql). heldUntil is
  // only set while the hold is on that ticking clock (status PENDING); once
  // countered or accepted the hold has no expiry of its own, so there's no
  // countdown to show, just the fact that it's held.
  const isMyHold = myOffer !== null && card.holdingOfferId === myOffer.id;
  const heldByOther = card.holdingOfferId !== null && !isMyHold;
  const holdRemainingMs = useCountdown(card.heldUntil);
  const holdCountdownLabel = card.heldUntil && holdRemainingMs > 0 ? formatCountdown(holdRemainingMs) : null;

  const inStock = card.quantityAvailable > 0;
  const isSold = card.status === "SOLD";
  const images = card.images;

  const myPendingClaims = myClaims.filter((c) => c.status === "PENDING");
  const myPendingQuantity = myPendingClaims.reduce((sum, c) => sum + c.quantity, 0);
  // Covers both an unpaid claim (PENDING) and an already-paid one (SOLD) -
  // either way, this buyer already secured a unit of this card, most often
  // via an accepted offer. Without this, "Add to Cart" stayed clickable for
  // them even though the card had simultaneously gone SOLD (their own
  // claim took the last unit) - clicking it silently queued them for a
  // second unit of something they already have, at the card's regular
  // listed price instead of their negotiated one, since a plain cart add
  // has no idea an offer/claim exists.
  // A mystery pack buyer can always pick another numbered pack, so an earlier claim never blocks it.
  const alreadyHoldsClaim = !isMystery && myClaims.length > 0;
  const myQueueIndex = buyer ? queue.findIndex((q) => q.buyerId === buyer.id) : -1;
  const isQueued = myQueueIndex !== -1;
  const inCart = isInCart(card.id);
  const maxQty = Math.max(1, card.quantityAvailable);

  let cartLabel = inStock ? "Add to Cart" : "Join Waitlist";
  let cartDisabled = false;
  if (heldByOther) {
    // Checked first - none of the reasons below are even relevant while
    // someone else's offer holds the whole card.
    cartLabel = "On Hold - Unavailable";
    cartDisabled = true;
  } else if (alreadyHoldsClaim) {
    cartLabel = "Already Claimed";
    cartDisabled = true;
  } else if (isQueued) {
    cartLabel = "In Queue";
    cartDisabled = true;
  } else if (offerAccepted) {
    // That price lives in My Dibs, and buying here would charge full price instead.
    cartLabel = "Offer Accepted - Buy in My Dibs";
    cartDisabled = true;
  } else if (offerPending) {
    // Waiting on the seller's response - buying at full price out from
    // under their own pending offer would be confusing. Doesn't apply once
    // COUNTERED - the seller already responded, it's the buyer's turn.
    cartLabel = "Offer Pending - Awaiting Response";
    cartDisabled = true;
  } else if (inCart) {
    cartLabel = "Remove from Cart";
  } else if (isMystery && !inStock) {
    cartLabel = "Sold Out";
    cartDisabled = true;
  } else if (isMystery && pickedPack === null) {
    cartLabel = "Choose a pack";
    cartDisabled = true;
  }

  const handleCartToggle = () => {
    if (cartDisabled) return;
    if (inCart) {
      removeFromCart(card.id);
      return;
    }
    addToCart(card.id, qty, fulfillmentMethod, codAvailable && fulfillmentMethod === "SHIP" ? paymentMethod : "PREPAID", undefined, isMystery ? pickedPack : null);
    setAddedNotice(true);
    setTimeout(() => setAddedNotice(false), 3000);
  };

  return (
    <div className="mx-auto max-w-[90rem] px-4 py-6 sm:px-6 xl:px-8">
      <Link
        href={card.franchise ? `/${card.franchise}` : "/"}
        onClick={(e) => {
          // Prefer actually going back to wherever the buyer came from; the
          // href above only ever serves as the fallback destination - both
          // for a direct/shared link with no history to return to, and for
          // the very first render before canGoBack's real value is known.
          if (canGoBack) {
            e.preventDefault();
            router.back();
          }
        }}
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-foreground-muted transition-colors hover:text-foreground"
      >
        <ArrowLeft size={16} />
        Back
      </Link>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2 xl:grid-cols-[minmax(0,34rem)_minmax(0,1fr)] xl:gap-14">
        <div>
          <div className="relative aspect-3/4 w-full overflow-hidden rounded-2xl border border-card-border bg-navy-950/5">
            {images[activeImage] ? (
              // eslint-disable-next-line @next/next/no-img-element -- arbitrary seller-supplied image URLs, not local assets
              <img
                src={images[activeImage]}
                alt={card.title}
                fetchPriority="high"
                decoding="async"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-foreground-muted">
                <ImageOff size={40} />
              </div>
            )}
          </div>
          {images.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {images.map((url, i) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => setActiveImage(i)}
                  className={cn(
                    "h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition-colors",
                    i === activeImage
                      ? "border-gold"
                      : "border-card-border opacity-70 hover:opacity-100",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary seller-supplied image URLs, not local assets */}
                  <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {card.productType === "SEALED" ? (
              <SealedTypeBadge sealedType={card.sealedType} />
            ) : isMystery ? (
              <MysteryPackBadge />
            ) : (
              <>
                <ConditionBadges conditionGrade={card.conditionGrade} />
                {card.rarity !== "Other" && <RarityBadge rarity={card.rarity} franchise={card.franchise} />}
              </>
            )}
            {card.isFlashSale && <Badge tone="pending">Flash Sale</Badge>}
            {card.allowInstallments && !isSold && <Badge tone="gold">Installments available</Badge>}
            {card.status !== "AVAILABLE" && <StatusBadge status={card.status} />}
            {isNegotiating && !isSold && <Badge tone="gold">Negotiating</Badge>}
          </div>

          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-foreground">{card.title}</h1>
              {hasKnownSet(card.setName) && <p className="text-foreground-muted">{card.setName}</p>}
            </div>
            {buyer && (
              <button
                type="button"
                onClick={() => toggleWishlist(card.id)}
                aria-pressed={wishlisted}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                  wishlisted
                    ? "border-gold bg-gold text-navy-950"
                    : "border-card-border text-foreground-muted hover:border-gold/50 hover:text-foreground",
                )}
              >
                <Heart size={14} fill={wishlisted ? "currentColor" : "none"} />
                {wishlisted ? "Saved" : "Save"}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between border-y border-card-border py-3">
            <div>
              <span className="text-3xl font-bold tabular-nums text-gold-ink">{formatCurrency(card.price)}</span>
              {card.quantity > 1 && (
                <p className="text-xs text-foreground-muted">
                  {card.quantityAvailable} of {card.quantity} available
                </p>
              )}
            </div>
            {initialSellerProfile ? (
              <Link
                href={`/sellers/${initialSellerProfile.handle}`}
                className="flex min-h-10 items-center gap-1.5 text-sm text-foreground-muted transition-colors hover:text-gold"
              >
                <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border border-gold/40 bg-navy-950 text-gold">
                  {initialSellerProfile.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- arbitrary seller-supplied image URL
                    <img src={initialSellerProfile.avatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Store size={12} />
                  )}
                </span>
                Owner: {initialSellerProfile.displayName}
              </Link>
            ) : (
              <span className="text-sm text-foreground-muted">Seller: {card.sellerHandle}</span>
            )}
          </div>

          {myOffer && (
            <div
              className={cn(
                "flex items-center justify-between gap-3 rounded-xl px-4 py-3",
                offerAccepted ? "bg-available-bg" : "bg-pending-bg",
              )}
            >
              <span
                suppressHydrationWarning
                className={cn(
                  "flex items-center gap-1.5 text-sm font-medium",
                  offerAccepted ? "text-available" : "text-pending",
                )}
              >
                {offerAccepted ? <CheckCircle2 size={14} /> : <Hourglass size={14} />}
                {offerPending && (
                  <>
                    Waiting for the seller to respond to your offer of {formatCurrency(myOffer.offeredAmount)}.
                    {holdCountdownLabel && ` Time left: ${holdCountdownLabel}.`}
                  </>
                )}
                {offerCountered && `Seller countered at ${formatCurrency(myOffer.counterAmount ?? myOffer.offeredAmount)}.`}
                {offerAccepted &&
                  `Your offer of ${formatCurrency(myOffer.agreedAmount ?? myOffer.offeredAmount)} was accepted.`}
              </span>
              {/* All negotiations - responding to a counter, adding an accepted offer to cart - happen in My Dibs now, not here, so managing several offers at once doesn't mean hopping between card pages. */}
              <Link
                href="/account/dibs"
                className="shrink-0 whitespace-nowrap text-sm font-semibold text-gold underline-offset-2 hover:underline"
              >
                {offerPending ? "View in My Dibs" : "Manage in My Dibs"}
              </Link>
            </div>
          )}

          {heldByOther && (
            <div className="flex items-center gap-1.5 rounded-xl bg-pending-bg px-4 py-3 text-sm font-medium text-pending">
              <Lock size={14} className="shrink-0" />
              <span suppressHydrationWarning>
                This card is on hold — another buyer is negotiating on it.
                {holdCountdownLabel
                  ? ` It'll be available again in ${holdCountdownLabel} if the seller doesn't accept.`
                  : " Check back later to see if it's available."}
              </span>
            </div>
          )}

          {(myPendingQuantity > 0 || queue.length > 0) && (
            <div className="flex flex-col gap-1 rounded-xl bg-pending-bg px-4 py-3">
              {myPendingQuantity > 0 && (
                <span className="flex items-center gap-1.5 text-sm font-medium text-available">
                  <CheckCircle2 size={14} />
                  You have dibs on {myPendingQuantity} — complete payment via Messenger.
                </span>
              )}
              {isQueued && (
                <span className="flex items-center gap-1.5 text-sm font-medium text-pending">
                  <Hourglass size={14} />
                  You&apos;re #{myQueueIndex + 1} in queue, waiting for {queue[myQueueIndex].requestedQuantity} unit
                  {queue[myQueueIndex].requestedQuantity === 1 ? "" : "s"}
                  {queue[myQueueIndex].lockedPrice != null && ` at ${formatCurrency(queue[myQueueIndex].lockedPrice)}`}.
                </span>
              )}
              {queue.length > 0 && (
                <span className="text-xs text-foreground-muted">
                  {queue.length} {queue.length === 1 ? "person" : "people"} waiting in queue
                </span>
              )}
            </div>
          )}

          {isSold && !alreadyHoldsClaim && (
            <div className="rounded-xl bg-sold-bg px-4 py-3 text-sm font-medium text-sold">Sold Out</div>
          )}

          {addedNotice && (
            <p className="flex items-center gap-1.5 text-sm text-available">
              <ShoppingCart size={14} />
              Added to cart.
            </p>
          )}

          {inStock && !isMystery && card.quantityAvailable > 1 && !inCart && !isQueued && !alreadyHoldsClaim && !offerAccepted && (
            <div className="flex items-center gap-3">
              <label className="text-xs font-medium uppercase tracking-wide text-foreground-muted">Quantity</label>
              <div className="inline-flex items-center rounded-lg border border-card-border">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  disabled={qty <= 1}
                  aria-label="Decrease quantity"
                  className="flex h-9 w-9 items-center justify-center text-foreground-muted transition-colors hover:text-gold disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus size={14} />
                </button>
                <Input
                  type="number"
                  min={1}
                  max={maxQty}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)))}
                  className="h-9 w-12 rounded-none border-x border-y-0 border-card-border text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                  disabled={qty >= maxQty}
                  aria-label="Increase quantity"
                  className="flex h-9 w-9 items-center justify-center text-foreground-muted transition-colors hover:text-gold disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus size={14} />
                </button>
              </div>
              <span className="text-xs text-foreground-muted">{card.quantityAvailable} available</span>
            </div>
          )}

          {isMystery && inStock && !inCart && !heldByOther && (
            <MysteryPackPicker count={card.quantity} taken={takenPacks} value={pickedPack} onChange={setPack} />
          )}

          {inStock && !inCart && !isQueued && !alreadyHoldsClaim && !offerAccepted && (
            <div className="flex flex-col gap-1.5">
              <span id="fulfillment-label" className="text-xs font-medium uppercase tracking-wide text-foreground-muted">
                Fulfillment
              </span>
              <div className="flex gap-2" role="group" aria-labelledby="fulfillment-label">
                {(
                  [
                    { key: "SHIP" as const, label: "Ship Out", icon: Truck },
                    { key: "STASH" as const, label: "Stash With Us", icon: PackageCheck },
                  ]
                ).map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={fulfillmentMethod === key}
                    onClick={() => {
                      setFulfillmentMethod(key);
                      // Cash on Delivery implies a courier delivering the item - doesn't
                      // apply if the seller is just holding it, so switching to Stash
                      // resets payment back to Pay Now instead of leaving a stale COD
                      // choice that the Payment toggle below is about to hide anyway.
                      if (key === "STASH") setPaymentMethod("PREPAID");
                    }}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                      fulfillmentMethod === key
                        ? "border-gold bg-gold/15 text-foreground ring-1 ring-gold"
                        : "border-card-border text-foreground-muted hover:border-gold/50 hover:text-foreground",
                    )}
                  >
                    <Icon size={14} />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {inStock && codAvailable && fulfillmentMethod === "SHIP" && !inCart && !isQueued && !alreadyHoldsClaim && !offerAccepted && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium uppercase tracking-wide text-foreground-muted">Payment</label>
              <div className="flex gap-2">
                {(
                  [
                    { key: "PREPAID" as const, label: "Pay Now", icon: Wallet },
                    { key: "COD" as const, label: "Cash on Delivery", icon: Banknote },
                  ]
                ).map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={paymentMethod === key}
                    onClick={() => setPaymentMethod(key)}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                      paymentMethod === key
                        ? "border-gold bg-gold/15 text-foreground ring-1 ring-gold"
                        : "border-card-border text-foreground-muted hover:border-gold/50 hover:text-foreground",
                    )}
                  >
                    <Icon size={14} />
                    {label}
                  </button>
                ))}
              </div>
              {paymentMethod === "COD" && initialSellerProfile?.codWeekday != null && (
                <p className="text-xs text-foreground-muted">
                  Ships out the next {weekdayLabel(initialSellerProfile.codWeekday)} - pay in cash when it arrives.
                </p>
              )}
            </div>
          )}

          <div className={cn("grid gap-3", card.isNegotiable && !isMystery ? "grid-cols-2" : "grid-cols-1")}>
            <Button
              variant={cartDisabled ? "disabled" : inCart ? "outline" : "primary"}
              disabled={cartDisabled}
              onClick={handleCartToggle}
            >
              <ShoppingCart size={15} />
              {cartLabel}
            </Button>
            {card.isNegotiable && !isMystery && (
              <Button
                variant={inStock && !alreadyHoldsClaim && !hasOpenOffer && !heldByOther ? "gold" : "disabled"}
                disabled={!inStock || alreadyHoldsClaim || hasOpenOffer || heldByOther}
                onClick={() => setOfferOpen(true)}
              >
                Make Offer
              </Button>
            )}
          </div>

          {initialSellerProfile && (
            <Link
              href={`/sellers/${initialSellerProfile.handle}`}
              className="group relative mt-2 overflow-hidden rounded-2xl border border-card-border bg-navy-950 transition-colors hover:border-gold/50"
            >
              <div className="relative flex items-center gap-4 p-5">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-gold bg-navy-950 text-gold">
                  {initialSellerProfile.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- arbitrary seller-supplied image URL
                    <img src={initialSellerProfile.avatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Store size={24} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-bold text-ivory">{initialSellerProfile.displayName}</p>
                  {initialSellerProfile.bio && (
                    <p className="line-clamp-2 text-sm text-ivory/70">{initialSellerProfile.bio}</p>
                  )}
                  {initialSellerProfile.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {initialSellerProfile.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-navy-950/60 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-gold"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <ArrowRight
                  size={18}
                  className="shrink-0 text-gold/60 transition-colors group-hover:text-gold"
                />
              </div>
            </Link>
          )}
        </div>
      </div>

      <OfferModal
        card={card}
        open={offerOpen}
        onClose={() => setOfferOpen(false)}
        offerHoldHours={initialSellerProfile?.offerHoldHours}
      />
    </div>
  );
}
