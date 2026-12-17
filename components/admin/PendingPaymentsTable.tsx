"use client";
import { StoreBadge } from "@/components/admin/StoreBadge";
import type { StoreLabel } from "@/lib/storeLabels";
import { BuyerName } from "@/components/admin/BuyerName";
import type { BuyerAliasInfo } from "@/lib/buyerAlias";

import { Fragment, useMemo, useState, useTransition } from "react";
import { AlertTriangle, CheckCheck, ImageOff, LayoutGrid, List, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { cn, extractErrorMessage, formatRelativeTime, formatCurrency, isStalePending } from "@/lib/utils";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { confirmPaid, confirmPaidMany, promoteNextInQueue, cancelRelist } from "@/app/admin/orderActions";
import { PaymentProofButton } from "@/components/admin/PaymentProofButton";
import { ClaimPlanPanel, ClaimPlanView } from "@/components/admin/ClaimPlanPanel";
import { useNegotiatingCardIds } from "@/hooks/useNegotiatingCardIds";

/** One PENDING card_claims row joined to its card - a card can now have several of these at once, one per buyer. */
export interface PendingClaimView {
  id: string;
  cardId: string;
  cardTitle: string;
  cardImage: string | null;
  buyerHandle: string;
  orderId: string | null;
  quantity: number;
  unitPrice: number;
  claimedAt: number;
  /** Short-lived link to the buyer's payment screenshot, when they sent one. */
  proofUrl: string | null;
  proofNote: string | null;
  /** The buyer's installment plan on this order (requested or approved), when there is one. */
  plan: ClaimPlanView | null;
  /** Whose store the card is from - only set for a Super Admin viewing "All stores". */
  store?: StoreLabel | null;
}

type View = "list" | "tiles";

/** Every pending claim from one buyer, regardless of which order(s) they came from - a buyer who ordered several cards at once (or across separate orders) otherwise scatters across the flat list with nothing tying their claims together. */
interface BuyerGroup {
  buyerHandle: string;
  claims: PendingClaimView[];
  totalAmount: number;
  /** Max, not min - "most recent activity from this buyer," so the group sort surfaces whoever just did something over a buyer who's been sitting quiet. */
  latestClaimedAt: number;
}

export function PendingPaymentsTable({
  claims,
  queueCounts,
  aliases = {},
}: {
  claims: PendingClaimView[];
  queueCounts: Record<string, number>;
  /** This admin's own sub usernames, by buyer @handle (private to them). */
  aliases?: Record<string, BuyerAliasInfo>;
}) {
  const negotiatingCardIds = useNegotiatingCardIds();
  // Today in the Philippines, for reading installment plans (which date is due, which is overdue).
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const confirm = useConfirm();
  // Defaults to tiles - a card's photo is the fastest way to tell claims on
  // similarly-named cards apart, which a text-only row couldn't do.
  const [view, setView] = useState<View>("tiles");

  // Grouped by buyer and sorted most-recent-first.
  const groups = useMemo<BuyerGroup[]>(() => {
    const byBuyer = new Map<string, PendingClaimView[]>();
    for (const claim of claims) {
      const bucket = byBuyer.get(claim.buyerHandle);
      if (bucket) bucket.push(claim);
      else byBuyer.set(claim.buyerHandle, [claim]);
    }
    const result: BuyerGroup[] = [...byBuyer.entries()].map(([buyerHandle, groupClaims]) => ({
      buyerHandle,
      claims: groupClaims,
      totalAmount: groupClaims.reduce((sum, c) => sum + c.unitPrice * c.quantity, 0),
      latestClaimedAt: Math.max(...groupClaims.map((c) => c.claimedAt)),
    }));
    result.sort((a, b) => b.latestClaimedAt - a.latestClaimedAt);
    return result;
  }, [claims]);

  const run = (id: string, action: () => Promise<void>) => {
    setError(null);
    setNotice(null);
    setBusyId(id);
    startTransition(async () => {
      try {
        await action();
      } catch (err) {
        setError(extractErrorMessage(err) ?? "Action failed");
      } finally {
        setBusyId(null);
      }
    });
  };

  const confirmAll = async (group: BuyerGroup) => {
    const count = group.claims.length;
    const confirmed = await confirm({
      title: "Confirm all payments",
      message: `Confirm payment for all ${count} pending card${count === 1 ? "" : "s"} from ${group.buyerHandle} (${formatCurrency(group.totalAmount)})? They'll be emailed once.`,
      confirmLabel: `Confirm ${count} payments`,
    });
    if (!confirmed) return;
    run(`group:${group.buyerHandle}`, async () => {
      const result = await confirmPaidMany(group.claims.map((c) => c.id));
      if (result.failed > 0) {
        setError(`${result.confirmed} confirmed, ${result.failed} could not be confirmed: ${result.firstError ?? "unknown error"}`);
      } else {
        setNotice(`Confirmed ${result.confirmed} payment${result.confirmed === 1 ? "" : "s"} from ${group.buyerHandle}.`);
      }
    });
  };

  if (claims.length === 0) {
    return <p className="py-10 text-center text-sm text-foreground-muted">No pending payments.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2">
        {([
          { key: "list" as const, label: "List", icon: List },
          { key: "tiles" as const, label: "Tiles", icon: LayoutGrid },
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

      {error && <p className="text-sm text-sold">{error}</p>}
      {notice && <p className="text-sm text-available">{notice}</p>}

      <div className="space-y-5">
        {groups.map((group) => (
          <div key={group.buyerHandle} className="overflow-hidden rounded-2xl border border-card-border">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-card px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <BuyerName handle={group.buyerHandle} info={aliases[group.buyerHandle]} />
                <span className="text-xs text-foreground-muted">
                  {group.claims.length} card{group.claims.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {group.claims.length > 1 && (
                  <Button
                    variant="primary"
                    disabled={pending && busyId === `group:${group.buyerHandle}`}
                    onClick={() => confirmAll(group)}
                    className="px-3 py-1.5 text-xs"
                  >
                    <CheckCheck size={14} />
                    {pending && busyId === `group:${group.buyerHandle}` ? "Confirming..." : `Confirm all (${group.claims.length})`}
                  </Button>
                )}
                <span className="text-sm font-bold text-foreground">{formatCurrency(group.totalAmount)}</span>
                <span
                  suppressHydrationWarning
                  className={cn(
                    "inline-flex items-center gap-1 text-xs",
                    isStalePending(group.latestClaimedAt) ? "font-medium text-pending" : "text-foreground-muted",
                  )}
                  title={isStalePending(group.latestClaimedAt) ? "Claimed over 24 hours ago" : undefined}
                >
                  {isStalePending(group.latestClaimedAt) && <AlertTriangle size={12} />}
                  {formatRelativeTime(group.latestClaimedAt)}
                </span>
              </div>
            </div>

            {view === "tiles" ? (
              <div className="grid grid-cols-2 gap-4 border-t border-card-border p-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {group.claims.map((claim) => {
                  const queueCount = queueCounts[claim.cardId] ?? 0;
                  const busy = pending && busyId === claim.id;
                  return (
                    <div
                      key={claim.id}
                      className={cn(
                        "flex flex-col overflow-hidden rounded-2xl border bg-card",
                        busy ? "opacity-60" : "border-card-border",
                      )}
                    >
                      <div className="relative aspect-3/4 w-full bg-navy-950/5">
                        {claim.cardImage ? (
                          // eslint-disable-next-line @next/next/no-img-element -- arbitrary seller-supplied image URLs
                          <img src={claim.cardImage} alt={claim.cardTitle} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-foreground-muted">
                            <ImageOff size={24} />
                          </div>
                        )}
                        {negotiatingCardIds.has(claim.cardId) && (
                          <div className="absolute right-2 top-2">
                            <Badge tone="gold">Negotiating</Badge>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col gap-1 p-3 text-xs">
                        <p className="line-clamp-1 text-sm font-semibold text-foreground">{claim.cardTitle}</p>
                        <StoreBadge store={claim.store} className="w-fit" />
                        {claim.orderId ? (
                          <Badge tone="neutral" className="w-fit" title={claim.orderId}>
                            Order #{claim.orderId.slice(0, 8)}
                          </Badge>
                        ) : (
                          <Badge tone="gold" className="w-fit">Queue promotion</Badge>
                        )}
                        <div className="mt-1 flex items-center justify-between">
                          <span className="font-bold text-foreground">{formatCurrency(claim.unitPrice * claim.quantity)}</span>
                          <span className="text-foreground-muted">Qty {claim.quantity}</span>
                        </div>
                        {queueCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-pending">
                            <Users size={12} />
                            {queueCount} waiting
                          </span>
                        )}
                      </div>

                      {claim.plan && (
                        <div className="px-3 pb-3">
                          <ClaimPlanPanel claimId={claim.id} title={claim.cardTitle} plan={claim.plan} today={today} />
                        </div>
                      )}
                      <div className="flex flex-col gap-1.5 p-3 pt-0">
                        {claim.proofUrl && <PaymentProofButton url={claim.proofUrl} note={claim.proofNote} title={claim.cardTitle} className="px-2 py-1.5 text-xs" />}
                        <Button variant="primary" disabled={busy} onClick={() => run(claim.id, () => confirmPaid(claim.id))} className="px-2 py-1.5 text-xs">
                          Confirm Paid
                        </Button>
                        <div className="flex gap-1.5">
                          <Button
                            variant="outline"
                            disabled={busy || queueCount === 0}
                            onClick={() => run(claim.id, async () => { await promoteNextInQueue(claim.cardId); })}
                            className="flex-1 px-2 py-1.5 text-xs"
                          >
                            Next in Queue
                          </Button>
                          <Button
                            variant="danger"
                            disabled={busy}
                            onClick={() => run(claim.id, () => cancelRelist(claim.id))}
                            className="flex-1 px-2 py-1.5 text-xs"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto border-t border-card-border">
                <table className="w-full min-w-180 text-left text-sm">
                  <thead className="bg-card text-xs uppercase tracking-wide text-foreground-muted">
                    <tr>
                      <th scope="col" className="px-4 py-3">Card</th>
                      <th scope="col" className="px-4 py-3">Order</th>
                      <th scope="col" className="px-4 py-3">Qty</th>
                      <th scope="col" className="px-4 py-3">Price</th>
                      <th scope="col" className="px-4 py-3">Queue</th>
                      <th scope="col" className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.claims.map((claim) => {
                      const queueCount = queueCounts[claim.cardId] ?? 0;
                      const busy = pending && busyId === claim.id;
                      return (
                        <Fragment key={claim.id}>
                        <tr className="border-t border-card-border">
                          <td className="px-4 py-3 font-medium">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {claim.cardTitle}
                              <StoreBadge store={claim.store} />
                              {negotiatingCardIds.has(claim.cardId) && <Badge tone="gold">Negotiating</Badge>}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {claim.orderId ? (
                              <Badge tone="neutral" title={claim.orderId}>
                                Order #{claim.orderId.slice(0, 8)}
                              </Badge>
                            ) : (
                              <Badge tone="gold">Queue promotion</Badge>
                            )}
                          </td>
                          <td className="px-4 py-3">{claim.quantity}</td>
                          <td className="px-4 py-3">{formatCurrency(claim.unitPrice * claim.quantity)}</td>
                          <td className="px-4 py-3">
                            {queueCount > 0 ? (
                              <span className="inline-flex items-center gap-1 text-pending">
                                <Users size={14} />
                                {queueCount} waiting
                              </span>
                            ) : (
                              <span className="text-foreground-muted">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end gap-2">
                              {claim.proofUrl && <PaymentProofButton url={claim.proofUrl} note={claim.proofNote} title={claim.cardTitle} />}
                              <Button
                                variant="primary"
                                disabled={busy}
                                onClick={() => run(claim.id, () => confirmPaid(claim.id))}
                              >
                                Confirm Paid
                              </Button>
                              <Button
                                variant="outline"
                                disabled={busy || queueCount === 0}
                                onClick={() =>
                                  run(claim.id, async () => {
                                    await promoteNextInQueue(claim.cardId);
                                  })
                                }
                              >
                                Next in Queue
                              </Button>
                              <Button
                                variant="danger"
                                disabled={busy}
                                onClick={() => run(claim.id, () => cancelRelist(claim.id))}
                              >
                                Cancel / Re-list
                              </Button>
                            </div>
                          </td>
                        </tr>
                        {claim.plan && (
                          <tr>
                            <td colSpan={6} className="px-4 pb-3">
                              <ClaimPlanPanel claimId={claim.id} title={claim.cardTitle} plan={claim.plan} today={today} />
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
