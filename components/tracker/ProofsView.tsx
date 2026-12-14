"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Check, ExternalLink, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { confirmClaim, rejectClaim } from "@/app/tracker/paymentActions";
import { MarketProofCard, MarketProofItem } from "@/components/tracker/MarketProofCard";
import { cn, extractErrorMessage, formatCurrency } from "@/lib/utils";
import { dividerTitle, groupProofsByDay, isArchived, ARCHIVE_AFTER_DAYS } from "@/lib/tracker/proofArchive";
import { manilaDay } from "@/lib/tracker/proofDays";

export interface ProofItem {
  id: string;
  status: "PENDING" | "CONFIRMED" | "REJECTED";
  customerId: string;
  customerName: string;
  buyerHandle: string;
  method: "GCASH" | "MARIBANK";
  cardsAmount: number;
  sfAmount: number;
  note: string | null;
  rejectReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  /** Set when part of this waiting proof is for cards that are already paid: confirming would count that money twice. */
  overlapWarning: string | null;
  /** Short-lived signed link to the private screenshot. */
  proofUrl: string | null;
  cards: { name: string; amount: number; liveTitle: string; owner: string }[];
}

/** Groups a proof's cards by who owns them, keeping first-seen order. */
function groupByOwner(cards: ProofItem["cards"]) {
  const groups = new Map<string, { owner: string; cards: ProofItem["cards"]; total: number }>();
  for (const c of cards) {
    const g = groups.get(c.owner) ?? { owner: c.owner, cards: [], total: 0 };
    g.cards.push(c);
    g.total += c.amount;
    groups.set(c.owner, g);
  }
  return [...groups.values()];
}

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type Tab = "PENDING" | "DONE" | "ARCHIVE";

/**
 * Live Tracker proofs and marketplace payment screenshots in one inbox, grouped under a divider for each day (newest day first).
 * "To review" always shows everything waiting, however old. A reviewed proof stays in "Reviewed" for a week after it was sent, then moves to the Archive.
 * `today` is the Philippine calendar day, worked out on the server so every viewer sees the same week.
 */
export function ProofsView({ items, marketItems = [], today }: { items: ProofItem[]; marketItems?: MarketProofItem[]; today: string }) {
  const [tab, setTab] = useState<Tab>("PENDING");
  const [visibleDays, setVisibleDays] = useState(14);
  const pending = items.filter((i) => i.status === "PENDING");
  const done = items.filter((i) => i.status !== "PENDING");
  const recent = done.filter((i) => !isArchived(manilaDay(i.createdAt), today));
  const archived = done.filter((i) => isArchived(manilaDay(i.createdAt), today));
  const shown = tab === "PENDING" ? pending : tab === "DONE" ? recent : archived;
  // Marketplace screenshots only exist while they wait for review: confirming or rejecting one takes it off the list.
  const shownMarket = tab === "PENDING" ? marketItems : [];
  const toReview = pending.length + marketItems.length;
  const days = groupProofsByDay([
    ...shown.map((item) => ({ at: item.createdAt, amount: item.cardsAmount + item.sfAmount, node: <ProofCard key={item.id} item={item} /> })),
    ...shownMarket.map((item) => ({ at: item.uploadedAt, amount: item.total, node: <MarketProofCard key={item.key} item={item} /> })),
  ]);

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Payment proofs</h1>
      <div className="flex gap-2">
        {(
          [
            ["PENDING", "To review", toReview],
            ["DONE", "Reviewed", recent.length],
            ["ARCHIVE", "Archive", archived.length],
          ] as const
        ).map(([id, text, count]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setVisibleDays(14);
            }}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
              tab === id ? "border-gold bg-gold/10" : "border-card-border text-foreground-muted hover:text-foreground",
            )}
          >
            {text} <span className="text-xs text-foreground-muted">{count}</span>
          </button>
        ))}
      </div>

      {tab === "ARCHIVE" && archived.length > 0 && (
        <p className="text-xs text-foreground-muted">Reviewed proofs sent more than {ARCHIVE_AFTER_DAYS} days ago. Nothing is deleted.</p>
      )}

      {days.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-card-border py-12 text-center text-sm text-foreground-muted">
          {tab === "PENDING"
            ? "No payment proofs waiting for review."
            : tab === "DONE"
              ? `Nothing reviewed in the last ${ARCHIVE_AFTER_DAYS} days.`
              : "Nothing archived yet - proofs move here a week after they were sent."}
        </p>
      ) : (
        days.slice(0, visibleDays).map((day) => (
          <section key={day.day} aria-label={dividerTitle(day.day, today)} className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 rounded-xl border border-card-border bg-background-elevated px-3 py-2.5 text-sm">
              <h2 className="font-semibold">{dividerTitle(day.day, today)}</h2>
              <span className="text-xs text-foreground-muted">
                {day.count} proof{day.count === 1 ? "" : "s"} · {formatCurrency(day.total)}
              </span>
            </div>
            {day.entries.map((entry) => entry.node)}
          </section>
        ))
      )}
      {days.length > visibleDays && (
        <div className="text-center">
          <Button variant="outline" type="button" onClick={() => setVisibleDays((n) => n + 14)}>
            Show older days ({days.length - visibleDays} more)
          </Button>
        </div>
      )}
    </div>
  );
}

function ProofCard({ item }: { item: ProofItem }) {
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [paidOn, setPaidOn] = useState(todayLocal);
  const [rejecting, setRejecting] = useState(false);
  const [paidTwice, setPaidTwice] = useState(false);
  const [reason, setReason] = useState("");

  const run = (fn: () => Promise<void>) => {
    setError(null);
    startTransition(async () => {
      try {
        await fn();
      } catch (err) {
        setError(extractErrorMessage(err) ?? "Something went wrong.");
      }
    });
  };

  return (
    <section className="rounded-2xl border border-card-border bg-card p-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        {item.proofUrl ? (
          <a href={item.proofUrl} target="_blank" rel="noreferrer" className="shrink-0" title="Open the full screenshot">
            {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL, not optimisable by next/image */}
            <img src={item.proofUrl} alt={`Payment proof from ${item.customerName}`} className="h-48 w-40 rounded-lg border border-card-border bg-white object-cover object-top" />
            <span className="mt-1 flex items-center justify-center gap-1 text-xs text-foreground-muted">
              <ExternalLink size={11} /> Open full size
            </span>
          </a>
        ) : (
          <div className="flex h-48 w-40 shrink-0 items-center justify-center rounded-lg border border-dashed border-card-border text-xs text-foreground-muted">Screenshot unavailable</div>
        )}

        <div className="min-w-0 flex-1 space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/tracker/customers/${item.customerId}`} className="text-base font-semibold hover:text-gold">
              {item.customerName}
            </Link>
            {item.buyerHandle && <span className="text-xs text-foreground-muted">@{item.buyerHandle.replace(/^@/, "")}</span>}
            {item.status === "CONFIRMED" && <Badge tone="available">Confirmed</Badge>}
            {item.status === "REJECTED" && <Badge tone="sold">Rejected</Badge>}
            <span className="ml-auto text-xs text-foreground-muted">{item.createdAt.slice(0, 16).replace("T", " ")}</span>
          </div>

          <p>
            <span className="text-lg font-bold">{formatCurrency(item.cardsAmount + item.sfAmount)}</span>{" "}
            <span className="text-foreground-muted">via {item.method === "GCASH" ? "GCash" : "Maribank"}</span>
            {item.sfAmount > 0 && (
              <span className="text-foreground-muted">
                {" "}
                · cards {formatCurrency(item.cardsAmount)} + shipping fee {formatCurrency(item.sfAmount)}
              </span>
            )}
          </p>

          {item.cards.length > 0 ? (
            <div className="space-y-2">
              {groupByOwner(item.cards).map((g) => (
                <div key={g.owner} className="overflow-hidden rounded-lg border border-card-border">
                  <div className="flex items-center justify-between gap-2 bg-gold/15 px-2.5 py-1 text-xs font-semibold">
                    <span>
                      {g.owner} <span className="font-normal text-foreground-muted">· {g.cards.length} {g.cards.length === 1 ? "card" : "cards"}</span>
                    </span>
                    <span>{formatCurrency(g.total)}</span>
                  </div>
                  <ul className="space-y-0.5 px-2.5 py-1.5 text-xs text-foreground-muted">
                    {g.cards.map((c, i) => (
                      <li key={i} className="flex justify-between gap-2">
                        <span className="truncate">
                          {c.name} {c.liveTitle && <span className="opacity-70">· {c.liveTitle}</span>}
                        </span>
                        <span className="shrink-0">{formatCurrency(c.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-foreground-muted">No cards ticked (shipping fee only).</p>
          )}
          {item.note && <p className="rounded-lg bg-foreground/5 px-3 py-2 text-xs">&ldquo;{item.note}&rdquo;</p>}
          {item.status === "REJECTED" && item.rejectReason && <p className="text-xs text-sold">Reason given: {item.rejectReason}</p>}

          {error && <p className="text-sm text-sold">{error}</p>}
          {item.status === "PENDING" && item.overlapWarning && (
            <p role="alert" className="rounded-lg border border-pending/40 bg-pending-bg px-3 py-2 text-sm text-pending">
              <span className="font-semibold">Already paid: </span>
              {item.overlapWarning}
            </p>
          )}
          {item.status === "PENDING" && item.overlapWarning && (
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" checked={paidTwice} onChange={(e) => setPaidTwice(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-card-border accent-gold" />
              <span>I checked the transfer: {item.customerName} really paid this twice.</span>
            </label>
          )}

          {item.status === "PENDING" && (
            <div className="space-y-2 border-t border-card-border pt-3">
              {!rejecting ? (
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className="mb-1 block text-xs text-foreground-muted">Payment date</label>
                    <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                  </div>
                  <Button
                    variant="gold"
                    type="button"
                    disabled={pending || (Boolean(item.overlapWarning) && !paidTwice)}
                    onClick={async () => {
                      if (item.overlapWarning && !(await confirm({ title: "These cards are already paid", message: `${item.overlapWarning} Confirm only if ${item.customerName} really paid twice.`, confirmLabel: "Confirm anyway", tone: "danger" }))) return;
                      run(async () => {
                        const result = await confirmClaim(item.id, paidOn, paidTwice);
                        if (result.error) throw new Error(result.error);
                      });
                    }}
                  >
                    <Check size={14} /> {item.overlapWarning ? "Confirm anyway" : "Confirm payment"}
                  </Button>
                  <Button variant="outline" type="button" disabled={pending} onClick={() => setRejecting(true)}>
                    <X size={14} /> Reject
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs text-foreground-muted">Why? (the customer will see this)</label>
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Amount doesn't match the screenshot" maxLength={300} autoFocus />
                  <div className="flex gap-2">
                    <Button variant="danger" type="button" disabled={pending} onClick={() => run(() => rejectClaim(item.id, reason))}>
                      Reject proof
                    </Button>
                    <Button variant="outline" type="button" onClick={() => setRejecting(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
