"use client";

import { BuyerName } from "@/components/admin/BuyerName";
import Link from "next/link";
import { FormEvent, useMemo, useState, useTransition } from "react";
import { ArrowLeft, CalendarClock, ClipboardCopy, Package, Pencil, Trash2, Truck, Undo2, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { ShipDialog } from "@/components/tracker/ShipDialog";
import { PayDialog } from "@/components/tracker/PayDialog";
import { CardPaymentDialog } from "@/components/tracker/CardPaymentDialog";
import { SaleThumb } from "@/components/tracker/SaleThumb";
import { ShippingFeeToggle } from "@/components/tracker/ShippingFeeToggle";
import { ownerColor } from "@/lib/tracker/ownerColors";
import { evaluatePlan } from "@/lib/tracker/installments";
import { PlanDialog } from "@/components/tracker/PlanDialog";
import { Select } from "@/components/ui/Select";
import { deleteCustomer, findBuyers, linkCustomerBuyer, renameCustomer, saveCustomer } from "@/app/tracker/customerActions";
import { deletePayment, recordPayment, recordPayments, setPaymentLive, markCardUnpaid } from "@/app/tracker/paymentActions";
import { deleteSale, setSalesDistributed, setSalesForShipping } from "@/app/tracker/salesActions";
import { undoShipment } from "@/app/tracker/shippingActions";
import { copyText } from "@/lib/tracker/clipboard";
import { buildStatementText, computeStatement } from "@/lib/tracker/statement";
import { CustomerTotals } from "@/lib/tracker/money";
import { PendingProofInfo, proofsWaitingFor, waitingProofText } from "@/lib/tracker/proofWarnings";
import { statementOrders } from "@/lib/tracker/statementOrders";
import { canShipWithParcel, combinedOwed, marketplaceStatementItems, marketplaceSummary, MarketClaim } from "@/lib/tracker/marketplaceLink";
import {
  ISLAND_GROUP_LABELS,
  islandGroupForRegion,
  REGIONS,
  shippingFeeFor,
  zipMismatchWarning,
} from "@/lib/tracker/regions";
import type {
  TrackerCustomer,
  TrackerLive,
  TrackerPayment,
  TrackerPlan,
  TrackerSale,
  TrackerSettings,
  TrackerShipment,
} from "@/lib/tracker/data";
import { AccountHistory } from "@/components/tracker/AccountHistory";
import { LiveFooter } from "@/components/tracker/LiveFooter";
import { cn, extractErrorMessage, formatCurrency } from "@/lib/utils";

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface Props {
  customer: TrackerCustomer;
  totals: CustomerTotals;
  lives: TrackerLive[];
  sales: TrackerSale[];
  payments: TrackerPayment[];
  shipments: TrackerShipment[];
  settings: TrackerSettings;
  /** How much of each card is already paid (payments made for a live settle that live first). */
  paidBySale: Record<string, number>;
  /** The marketplace account this customer is linked to (they can sign in and see their own orders), if any. */
  linkedBuyer: { id: string; handle: string; fullName: string; alias: string | null } | null;
  /** This customer's open installment plans (requested or approved), one per card at most. */
  plans: TrackerPlan[];
  /** Their marketplace orders on this seller's cards (empty when the customer isn't linked to an account). */
  marketplace: MarketClaim[];
  /** This customer's proofs still waiting for review - paying the same cards by hand while one is waiting asks first. */
  pendingProofs: PendingProofInfo[];
}

const label = "mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted";
const panel = "rounded-2xl border border-card-border bg-card p-4";

export function CustomerDetail({ customer, totals, lives, sales, payments, shipments, settings, paidBySale, linkedBuyer, plans, marketplace, pendingProofs }: Props) {
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [buyerQuery, setBuyerQuery] = useState("");
  const [buyerResults, setBuyerResults] = useState<{ id: string; handle: string; fullName: string; alias: string | null }[] | null>(null);
  // Copied invoices leave the shipping fee out unless this is switched on.
  const [includeShipping, setIncludeShipping] = useState(false);

  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(customer.name);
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

  // ---- Address ----
  const [addr, setAddr] = useState({
    name: customer.name,
    region: customer.region ?? "",
    provinceCity: customer.provinceCity ?? "",
    barangay: customer.barangay ?? "",
    zip: customer.zip ?? "",
    street: customer.street ?? "",
  });
  const group = islandGroupForRegion(addr.region);
  const zipWarning = zipMismatchWarning(addr.region, addr.zip);
  const dirty =
    addr.name !== customer.name ||
    addr.region !== (customer.region ?? "") ||
    addr.provinceCity !== (customer.provinceCity ?? "") ||
    addr.barangay !== (customer.barangay ?? "") ||
    addr.zip !== (customer.zip ?? "") ||
    addr.street !== (customer.street ?? "");

  // ---- Payment form ----
  const [pay, setPay] = useState({ liveId: "", amount: "", method: "GCASH" as "GCASH" | "MARIBANK", purpose: "CARDS" as "CARDS" | "SHIPPING", paidOn: todayLocal(), note: "" });
  const submitPayment = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(pay.amount);
    if (!Number.isFinite(amount) || amount <= 0) return setError("Enter a payment amount above zero.");
    if (pay.purpose === "CARDS") {
      const waiting = proofsWaitingFor(pendingProofs, { liveId: pay.liveId || null });
      if (waiting.length > 0 && !(await confirm({ title: "A payment proof is already waiting", message: waitingProofText(customer.name, waiting), confirmLabel: "Record anyway", tone: "danger" }))) return;
    }
    run(async () => {
      await recordPayment({ customerId: customer.id, liveId: pay.liveId || null, amount, method: pay.method, purpose: pay.purpose, paidOn: pay.paidOn, note: pay.note });
      setPay((p) => ({ ...p, amount: "", note: "" }));
    });
  };

  // ---- Cards: pending vs shipped, selection, payment status ----
  const liveById = useMemo(() => new Map(lives.map((l) => [l.id, l])), [lives]);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const paidOf = (id: string) => paidBySale[id] ?? 0;
  const leftOf = (s: TrackerSale) => round2(s.amount - paidOf(s.id));
  // A card is "shipped" once it's in a parcel (shipping) or handed over (not shipping); everything else is still pending.
  const isDone = (s: TrackerSale) => s.shipmentId !== null || s.distributedAt !== null;
  const byOrder = (a: TrackerSale, b: TrackerSale) =>
    (liveById.get(a.liveId)?.liveDate ?? "").localeCompare(liveById.get(b.liveId)?.liveDate ?? "") || a.createdAt.localeCompare(b.createdAt);
  const pendingCards = sales.filter((s) => !isDone(s)).sort(byOrder);
  const shippedCards = sales.filter(isDone).sort(byOrder);
  const market = marketplaceSummary(marketplace);
  const owedTotal = combinedOwed(totals.balance, market);
  const pendingTotal = round2(pendingCards.reduce((n, s) => n + s.amount, 0));
  const pendingPaid = round2(pendingCards.reduce((n, s) => n + paidOf(s.id), 0));
  const pendingPct = pendingTotal > 0 ? Math.min(100, Math.round((pendingPaid / pendingTotal) * 100)) : 0;

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Method used by the one-tap "Paid" button on each live's table.
  const [quickMethod, setQuickMethod] = useState<"GCASH" | "MARIBANK">("GCASH");
  // Lives ticked for the invoice. Nothing ticked = every pending live is copied; ticking some copies / marks paid just those.
  const [tickedLives, setTickedLives] = useState<Set<string>>(new Set());
  // Whether the payment dialog was opened from the ticked lives (rather than from individually ticked cards).
  const [payFromLives, setPayFromLives] = useState(false);
  const [shipOpen, setShipOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const selectedCards = sales.filter((s) => selected.has(s.id)).sort(byOrder);
  const selectedLeft = round2(selectedCards.reduce((n, s) => n + Math.max(0, leftOf(s)), 0));
  const toShip = selectedCards.filter((s) => s.shipmentId === null && s.forShipping);
  const toDistribute = selectedCards.filter((s) => s.distributedAt === null && s.shipmentId === null && !s.forShipping);
  const payableSelected = selectedCards.filter((s) => leftOf(s) > 0);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Every unpaid pending card of the ticked lives - what "Mark as paid" settles.
  const livePayCards = pendingCards.filter((x) => tickedLives.has(x.liveId) && leftOf(x) > 0);
  const livePayLeft = round2(livePayCards.reduce((n, x) => n + leftOf(x), 0));

  // One tap: records a payment for everything still unpaid in this table, tied to that live and to exactly those cards.
  // Shipping never does this on its own - only this button (or the payment dialogs) records money.
  const paidControl = (liveId: string, cards: TrackerSale[]) => {
    const due = cards.filter((c) => leftOf(c) > 0);
    if (due.length === 0) return <Badge tone="available">Paid</Badge>;
    const amount = round2(due.reduce((n, c) => n + leftOf(c), 0));
    return (
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Payment method for the Paid button"
          value={quickMethod}
          onChange={(e) => setQuickMethod(e.target.value as "GCASH" | "MARIBANK")}
          className="rounded-md border border-card-border bg-background-elevated px-1.5 py-1 text-xs text-foreground"
        >
          <option value="GCASH">GCash</option>
          <option value="MARIBANK">Maribank</option>
        </select>
        <Button
          variant="gold"
          type="button"
          className="px-3 py-1 text-xs"
          disabled={pending}
          onClick={async () => {
            const waiting = proofsWaitingFor(pendingProofs, { saleIds: due.map((c) => c.id) });
            if (waiting.length > 0 && !(await confirm({ title: "A payment proof is already waiting", message: waitingProofText(customer.name, waiting), confirmLabel: "Mark paid anyway", tone: "danger" }))) return;
            run(async () => {
              await recordPayments({
                customerId: customer.id,
                liveId,
                cardsAmount: amount,
                shippingAmount: 0,
                method: quickMethod,
                paidOn: todayLocal(),
                note: "",
                allocations: due.map((c) => ({ saleId: c.id, amount: leftOf(c) })),
              });
            });
          }}
        >
          Paid · {formatCurrency(amount)}
        </Button>
      </div>
    );
  };

  // Undoing a parcel puts every card in it back to pending - so say how many that is.
  const undoParcel = async (shipmentId: string) => {
    const count = sales.filter((x) => x.shipmentId === shipmentId).length;
    const ok = await confirm({
      title: "Undo this shipment?",
      message: `The whole parcel (${count} card${count === 1 ? "" : "s"}, possibly from several lives) goes back to pending and its shipping fee is removed from ${customer.name}'s balance.`,
      confirmLabel: "Undo shipment",
      tone: "danger",
    });
    if (ok) run(() => undoShipment(shipmentId));
  };

  const ShippedRow = ({ s }: { s: TrackerSale }) => {
    const color = ownerColor(s.ownerTag, settings.ownerLabels);
    const parcel = s.shipmentId ? shipments.find((sh) => sh.id === s.shipmentId) : null;
    return (
      <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm", color?.row)}>
        <input
          type="checkbox"
          aria-label={`Select ${s.cardName}`}
          checked={selected.has(s.id)}
          disabled={leftOf(s) <= 0}
          onChange={() => toggle(s.id)}
          className="h-4 w-4 rounded border-card-border accent-gold disabled:opacity-30"
        />
        <SaleThumb image={s.image} name={s.cardName} />
        <span className="min-w-0 flex-1">
          <span className={cn("inline-block max-w-full truncate rounded-md px-2 py-0.5 align-middle font-medium", color?.name)}>{s.cardName}</span>
        </span>
        <span className="font-medium">{formatCurrency(s.amount)}</span>
        {payBadge(s)}
        {cardPayButton(s)}
        {planControls(s)}
        {parcel ? (
          <>
            <Badge tone="available">
              <Truck size={12} className="mr-1" /> Shipped {parcel.shippedOn} · fee {formatCurrency(parcel.fee)}
            </Badge>
            <button type="button" disabled={pending} onClick={() => undoParcel(parcel.id)} className="inline-flex items-center gap-1 text-xs text-foreground-muted hover:text-sold disabled:opacity-40">
              <Undo2 size={12} /> Undo parcel
            </button>
          </>
        ) : (
          <>
            <Badge tone="available">
              <Package size={12} className="mr-1" /> Handed over {s.distributedAt?.slice(0, 10)}
            </Badge>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => setSalesDistributed([s.id], false))}
              className="inline-flex items-center gap-1 text-xs text-foreground-muted hover:text-sold disabled:opacity-40"
            >
              <Undo2 size={12} /> Undo
            </button>
          </>
        )}
      </li>
    );
  };

  // One table per live (oldest first), for both the pending and the shipped lists.
  const livesAsc = [...lives].sort((x, y) => x.liveDate.localeCompare(y.liveDate));
  // Invoices still owing come first, newest live to oldest; fully paid ones go to the end (also newest to oldest).
  const leftInLive = (cards: TrackerSale[]) => round2(cards.reduce((n, x) => n + x.amount - paidOf(x.id), 0));
  const pendingByLive = livesAsc
    .map((l) => ({ live: l, cards: pendingCards.filter((x) => x.liveId === l.id) }))
    .filter((g) => g.cards.length > 0)
    .sort((x, y) => Number(leftInLive(x.cards) <= 0) - Number(leftInLive(y.cards) <= 0) || y.live.liveDate.localeCompare(x.live.liveDate));
  const shippedByLive = livesAsc.map((l) => ({ live: l, cards: shippedCards.filter((x) => x.liveId === l.id) })).filter((g) => g.cards.length > 0);

  // ---- Pay a card in parts ----
  const [payCardId, setPayCardId] = useState<string | null>(null);
  // One tap per card: enter what was just paid (the card becomes "Partially paid"), or open the card's payment log once it's paid off.
  const cardPayButton = (s: TrackerSale) => {
    const left = leftOf(s);
    if (left <= 0 && paidOf(s.id) <= 0) return null;
    return (
      <button
        type="button"
        onClick={() => setPayCardId(s.id)}
        title={left > 0 ? "Record a payment on this card and see its payment log" : "See this card's payment log"}
        className="inline-flex items-center gap-1 rounded-md border border-gold/50 px-1.5 py-0.5 text-xs font-medium text-foreground hover:bg-gold/10"
      >
        <Wallet size={11} /> {left > 0 ? "Add payment" : "Payment log"}
      </button>
    );
  };

  // ---- Installment plans ----
  const [planCardId, setPlanCardId] = useState<string | null>(null);
  const todayStr = todayLocal();
  const planOf = (saleId: string) => plans.find((p) => p.saleId === saleId) ?? null;
  const activeEval = (s: TrackerSale) => {
    const plan = planOf(s.id);
    return plan?.status === "ACTIVE" ? evaluatePlan(plan.installments, paidOf(s.id), todayStr) : null;
  };

  // Plan status + a button to enter / review / edit a plan, shown on cards that still owe something (or already have a plan).
  const planControls = (s: TrackerSale) => {
    const plan = planOf(s.id);
    const ev = activeEval(s);
    if (!plan && leftOf(s) <= 0) return null;
    return (
      <span className="inline-flex items-center gap-1.5">
        {plan?.status === "REQUESTED" && <Badge tone="gold">Plan requested</Badge>}
        {ev && (ev.complete ? <Badge tone="available">Plan done</Badge> : ev.overdue ? <Badge tone="sold">Overdue · {ev.paidCount}/{ev.count}</Badge> : <Badge tone="pending">Plan {ev.paidCount}/{ev.count}</Badge>)}
        <button
          type="button"
          title={plan ? "Open this card's installment plan" : "Optional: agree due dates for this card's remaining payments"}
          onClick={() => setPlanCardId(s.id)}
          className="inline-flex items-center gap-1 rounded-md border border-card-border px-1.5 py-0.5 text-xs text-foreground-muted hover:border-gold/60 hover:text-foreground"
        >
          <CalendarClock size={11} /> {plan?.status === "REQUESTED" ? "Review" : plan ? "Plan" : "Due dates"}
        </button>
      </span>
    );
  };

  // Warn before shipping / handing over a card that's on a plan and still owes money. Nothing is blocked.
  const confirmPlanCardsGo = async (cards: TrackerSale[]): Promise<boolean> => {
    const owing = cards.filter((c) => (activeEval(c) || paidOf(c.id) > 0) && leftOf(c) > 0);
    if (owing.length === 0) return true;
    const owed = round2(owing.reduce((n, c) => n + leftOf(c), 0));
    return confirm({
      title: "Send before it's fully paid?",
      message: `${owing.length} of these cards ${owing.length === 1 ? "is" : "are"} only partly paid or on an installment plan and still owe ${formatCurrency(owed)} (${owing.map((c) => c.cardName).join(", ")}). Ship or hand over anyway?`,
      confirmLabel: "Send anyway",
      tone: "danger",
    });
  };

  // Paid status for a card, plus a way to take it back if it was ticked by mistake.
  const payBadge = (s: TrackerSale) => {
    const left = leftOf(s);
    const status =
      left <= 0 ? <Badge tone="available">Paid</Badge> : paidOf(s.id) > 0 ? <Badge tone="pending">Partially paid · {formatCurrency(left)} left</Badge> : <Badge tone="neutral">Unpaid</Badge>;
    if (paidOf(s.id) <= 0) return status;

    const takeBack = paidOf(s.id);
    return (
      <span className="inline-flex items-center gap-1.5">
        {status}
        <button
          type="button"
          disabled={pending}
          title="Take this card's payment back - it becomes unpaid again (other cards stay paid)"
          onClick={async () => {
            if (
              await confirm({
                title: "Mark this card unpaid?",
                message: `${formatCurrency(takeBack)} paid for ${s.cardName} will be taken back out of the payment(s) that covered it, and ${customer.name}'s balance goes back up. ${customer.name}'s other cards stay exactly as paid as they are now.`,
                confirmLabel: "Mark unpaid",
                tone: "danger",
              })
            )
              run(async () => {
                const result = await markCardUnpaid(s.id);
                if (result.error) setError(result.error);
              });
          }}
          className="inline-flex items-center gap-1 rounded-md border border-card-border px-1.5 py-0.5 text-xs text-foreground-muted hover:border-sold/50 hover:text-sold disabled:opacity-40"
        >
          <Undo2 size={11} /> Unpaid
        </button>
      </span>
    );
  };

  // The customer's PENDING balance only, grouped by order date (see lib/tracker/statement.ts).
  const statementInput = {
    customerName: customer.name,
    // Shipped / handed-over cards are treated as paid, so only PENDING cards of the ticked lives go on the invoice.
    orders: statementOrders({
      lives,
      pendingCards,
      paidOf,
      planFor: (id) => {
        const sale = sales.find((x) => x.id === id);
        const ev = sale ? activeEval(sale) : null;
        return ev ? { dueNow: ev.dueNow, next: ev.next ? { dueDate: ev.next.dueDate, amount: ev.next.amount } : null } : null;
      },
      liveIds: tickedLives,
    }),
    // The full balance also lists the customer's unpaid marketplace orders; an invoice for just the ticked lives doesn't.
    marketplace: tickedLives.size === 0 ? marketplaceStatementItems(marketplace) : undefined,
    includeShipping,
    shippingUnpaid: Math.max(0, totals.shippingCharged - totals.shippingPaid),
    awaitingShipCount: totals.awaitingShipCount,
    shippingFee: shippingFeeFor(customer.islandGroup, settings),
    islandGroup: customer.islandGroup,
    prepaidCredit: totals.prepaidShippingCredit,
    address: customer.address,
    showAddress: settings.showAddressOnInvoice,
    paymentInstructions: settings.paymentInstructions,
    qrLinks: [
      { label: "GCash", url: settings.gcashQrUrl ?? "" },
      { label: "Maribank", url: settings.maribankQrUrl ?? "" },
    ].filter((q) => q.url),
  };
  const pendingStatement = computeStatement(statementInput);

  const copyPending = async () => {
    const ok = await copyText(buildStatementText(statementInput));
    setCopied(ok);
    if (!ok) setError("Couldn't copy - your browser blocked clipboard access.");
    setTimeout(() => setCopied(false), 2000);
  };

  const stats = [
    { label: "Cards", value: formatCurrency(totals.cardsTotal) },
    { label: "Paid for cards", value: formatCurrency(totals.cardsPaid) },
    {
      label: totals.balance < 0 ? "Credit" : "Balance",
      value: formatCurrency(Math.abs(totals.balance)),
      tone: totals.balance > 0 ? "text-pending" : totals.balance < 0 ? "text-available" : "",
      hint: "cards only",
    },
    // Shipping fees are kept apart from the balance so a prepaid or unpaid fee never looks like a credit or a debt on the cards.
    {
      label: "Shipping fee",
      value: totals.shippingBalance < 0 ? `${formatCurrency(-totals.shippingBalance)} prepaid` : formatCurrency(totals.shippingBalance),
      tone: totals.shippingBalance > 0 ? "text-pending" : totals.shippingBalance < 0 ? "text-available" : "",
      hint: `charged ${formatCurrency(totals.shippingCharged)} · paid ${formatCurrency(totals.shippingPaid)}`,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Link href="/tracker/customers" aria-label="Back to customers" className="rounded-full p-1.5 text-foreground-muted hover:bg-foreground/10">
            <ArrowLeft size={18} />
          </Link>
          {renaming ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const r = await renameCustomer(customer.id, newName);
                  if (r.error) throw new Error(r.error);
                  setRenaming(false);
                });
              }}
            >
              <input aria-label="Customer name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} autoFocus className="rounded-lg border border-card-border bg-background px-2 py-1 text-lg font-bold" />
              <Button type="submit" variant="gold" className="px-3 py-1.5" disabled={pending || newName.trim() === "" || newName.trim() === customer.name}>Save</Button>
              <Button type="button" variant="outline" className="px-3 py-1.5" onClick={() => setRenaming(false)}>Cancel</Button>
            </form>
          ) : (
            <>
              <h2 className="text-xl font-bold">{customer.name}</h2>
              <button type="button" aria-label="Rename customer" title="Rename customer" onClick={() => { setNewName(customer.name); setRenaming(true); }} className="rounded-full p-1.5 text-foreground-muted hover:bg-foreground/10">
                <Pencil size={14} />
              </button>
            </>
          )}
          {customer.islandGroup && <Badge tone="neutral">{ISLAND_GROUP_LABELS[customer.islandGroup]}</Badge>}
          {totals.prepaidShippingCredit > 0 && <Badge tone="gold">{formatCurrency(totals.prepaidShippingCredit)} shipping prepaid</Badge>}
        </div>
      </div>

      {error && <p className="rounded-lg border border-sold/30 bg-sold-bg px-3 py-2 text-sm text-sold">{error}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className={panel}>
            <span className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{s.label}</span>
            <div className={`mt-1 text-2xl font-bold ${s.tone ?? ""}`}>{s.value}</div>
            {s.hint && <span className="text-xs text-foreground-muted">{s.hint}</span>}
          </div>
        ))}
      </div>

      {linkedBuyer && (
        <section className={panel}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">
              Marketplace orders <span className="text-sm font-normal text-foreground-muted">· @{linkedBuyer.handle.replace(/^@/, "")}</span>
            </h3>
            <p className="text-sm">
              Owes in total <span className="text-lg font-bold tabular-nums">{formatCurrency(owedTotal)}</span>
              <span className="block text-right text-xs text-foreground-muted sm:inline sm:pl-2">
                live {formatCurrency(Math.max(0, totals.balance))} + marketplace {formatCurrency(market.unpaid)}
              </span>
            </p>
          </div>
          {marketplace.length === 0 ? (
            <p className="py-3 text-sm text-foreground-muted">No open marketplace orders from this buyer.</p>
          ) : (
            <>
              <p className="mb-2 text-xs text-foreground-muted">
                {market.unpaidCount > 0 && `${market.unpaidCount} unpaid · `}
                {market.codCount > 0 && `${market.codCount} cash on delivery (${formatCurrency(market.cod)}) · `}
                {market.readyToShip.length > 0 && `${market.readyToShip.length} paid and ready to ship - they can go in the same parcel as the live cards · `}
                {market.stashed > 0 && `${market.stashed} stashed with you`}
              </p>
              {tickedLives.size === 0 && pendingStatement.totalToPay > 0 && (
                <Button variant="outline" type="button" className="mb-2" onClick={copyPending}>
                  <ClipboardCopy size={14} /> {copied ? "Copied!" : "Copy full balance (live + marketplace)"}
                </Button>
              )}
              <ul className="divide-y divide-card-border rounded-xl border border-card-border">
                {marketplace.slice(0, 30).map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    {c.image && (
                      // eslint-disable-next-line @next/next/no-img-element -- seller-supplied listing photo
                      <img src={c.image} alt="" loading="lazy" className="h-12 w-9 shrink-0 rounded border border-card-border object-cover" />
                    )}
                    <span className="min-w-32 flex-1 truncate">
                      {c.title}
                      {c.packNumber !== null && <span className="text-foreground-muted"> · Pack #{c.packNumber}</span>}
                    </span>
                    <span className="font-medium tabular-nums">{formatCurrency(c.amount)}</span>
                    {c.status === "PENDING" ? (
                      c.paymentMethod === "COD" ? (
                        <Badge tone="neutral">Cash on delivery</Badge>
                      ) : c.proofUploadedAt ? (
                        <Badge tone="gold">Proof sent</Badge>
                      ) : (
                        <Badge tone="pending">Unpaid</Badge>
                      )
                    ) : (
                      <Badge tone="available">Paid</Badge>
                    )}
                    {canShipWithParcel(c) ? <Badge tone="gold">Ready to ship</Badge> : c.status === "SOLD" && !c.shipped && <Badge tone="neutral">Stashed</Badge>}
                  </li>
                ))}
              </ul>
              {marketplace.some((c) => c.status === "PENDING" && c.proofPath) && (
                <p className="mt-2 text-xs text-foreground-muted">
                  Payment screenshots wait for you in <Link href="/tracker/proofs" className="text-gold-ink hover:underline">Proofs</Link>.
                </p>
              )}
            </>
          )}
        </section>
      )}

      {/* Pending cards - one table per live */}
      <section className={panel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">
            Pending <span className="text-sm font-normal text-foreground-muted">· {pendingCards.length} card{pendingCards.length === 1 ? "" : "s"} across {pendingByLive.length} live{pendingByLive.length === 1 ? "" : "s"}</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <ShippingFeeToggle on={includeShipping} onChange={setIncludeShipping} />
            {tickedLives.size === 0 && pendingStatement.totalToPay > 0 && (
              <Button variant="outline" type="button" onClick={copyPending}>
                <ClipboardCopy size={14} /> {copied ? "Copied!" : market.unpaidCount > 0 || market.codCount > 0 ? "Copy full balance" : "Copy pending balance"}
              </Button>
            )}
          </div>
        </div>

        {pendingCards.length > 0 && (
          <div className="mb-3">
            <div className="mb-1 flex items-baseline justify-between text-xs text-foreground-muted">
              <span>Paid on pending cards</span>
              <span>
                <span className="font-semibold text-foreground">{formatCurrency(pendingPaid)}</span> of {formatCurrency(pendingTotal)} · {pendingPct}%
              </span>
            </div>
            <div role="progressbar" aria-valuenow={pendingPct} aria-valuemin={0} aria-valuemax={100} aria-label="Paid on pending cards" className="h-2.5 overflow-hidden rounded-full bg-foreground/10">
              <div className={cn("h-full rounded-full transition-all", pendingPct >= 100 ? "bg-available" : "bg-gold")} style={{ width: `${pendingPct}%` }} />
            </div>
          </div>
        )}

        {tickedLives.size > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-sm">
            <span className="font-medium">
              {tickedLives.size} live{tickedLives.size === 1 ? "" : "s"} ticked · {formatCurrency(livePayLeft)} unpaid
            </span>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button variant="outline" type="button" className="px-3 py-1.5" onClick={copyPending}>
                <ClipboardCopy size={13} /> {copied ? "Copied!" : `Copy invoice (${tickedLives.size})`}
              </Button>
              {livePayCards.length > 0 && (
                <Button
                  variant="gold"
                  type="button"
                  className="px-3 py-1.5"
                  onClick={() => {
                    setPayFromLives(true);
                    setPayOpen(true);
                  }}
                >
                  <Wallet size={13} /> Mark as paid ({formatCurrency(livePayLeft)})
                </Button>
              )}
              <Button variant="outline" type="button" className="px-3 py-1.5" onClick={() => setTickedLives(new Set())}>
                Clear
              </Button>
            </div>
          </div>
        )}

        {selected.size > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-sm">
            <span className="font-medium">
              {selected.size} card{selected.size === 1 ? "" : "s"} selected · {formatCurrency(selectedLeft)} unpaid
            </span>
            <div className="ml-auto flex flex-wrap gap-2">
              {payableSelected.length > 0 && (
                <Button variant="gold" type="button" className="px-3 py-1.5" onClick={() => setPayOpen(true)}>
                  <Wallet size={13} /> Record payment for these
                </Button>
              )}
              {toShip.length > 0 && (
                <Button variant="outline" type="button" className="px-3 py-1.5" onClick={async () => (await confirmPlanCardsGo(toShip)) && setShipOpen(true)}>
                  <Truck size={13} /> Mark {toShip.length} shipped
                </Button>
              )}
              {toDistribute.length > 0 && (
                <Button
                  variant="outline"
                  type="button"
                  className="px-3 py-1.5"
                  disabled={pending}
                  onClick={async () => {
                    if (!(await confirmPlanCardsGo(toDistribute))) return;
                    run(async () => {
                      await setSalesDistributed(toDistribute.map((s) => s.id), true);
                      setSelected(new Set());
                    });
                  }}
                >
                  <Package size={13} /> Mark {toDistribute.length} distributed
                </Button>
              )}
              <Button variant="outline" type="button" className="px-3 py-1.5" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
            </div>
          </div>
        )}

        {pendingCards.length === 0 ? (
          <p className="py-6 text-center text-sm text-foreground-muted">{sales.length === 0 ? "No cards yet." : "Nothing pending - every card has been shipped or handed over."}</p>
        ) : (
          <div className="space-y-4">
            {pendingByLive.map(({ live, cards }) => {
              const total = round2(cards.reduce((n, x) => n + x.amount, 0));
              const paid = round2(cards.reduce((n, x) => n + paidOf(x.id), 0));
              const left = round2(total - paid);
              const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
              const ticked = tickedLives.has(live.id);
              const allSelected = cards.every((x) => selected.has(x.id));
              return (
                <div key={live.id} className={cn("overflow-hidden rounded-xl border", ticked ? "border-gold" : "border-card-border")}>
                  <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5", ticked ? "bg-gold/10" : "bg-foreground/5")}>
                    <input
                      type="checkbox"
                      aria-label={`Pick ${live.title} for the invoice`}
                      title="Tick to copy this live's invoice or mark it as paid"
                      checked={ticked}
                      onChange={() =>
                        setTickedLives((prev) => {
                          const next = new Set(prev);
                          if (next.has(live.id)) next.delete(live.id);
                          else next.add(live.id);
                          return next;
                        })
                      }
                      className="h-4 w-4 rounded border-card-border accent-gold"
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="font-semibold">{live.liveDate}</span> · {live.title}{" "}
                      <span className="text-xs text-foreground-muted">
                        · {cards.length} card{cards.length === 1 ? "" : "s"}
                      </span>
                    </span>
                    <div className="flex items-center gap-2 text-xs text-foreground-muted">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${live.title} paid`}>
                        <div className={cn("h-full rounded-full", pct >= 100 ? "bg-available" : "bg-gold")} style={{ width: `${pct}%` }} />
                      </div>
                      {left > 0 ? <span className="font-semibold text-pending">{formatCurrency(left)} left</span> : <span className="font-semibold text-available">paid</span>}
                    </div>
                    {left > 0 && <div className="ml-auto">{paidControl(live.id, cards)}</div>}
                  </div>
                  <div className="flex items-center gap-2 border-t border-card-border px-3 py-1 text-xs text-foreground-muted">
                    <input
                      type="checkbox"
                      aria-label={`Select all cards of ${live.title}`}
                      checked={allSelected}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          for (const x of cards) {
                            if (e.target.checked) next.add(x.id);
                            else next.delete(x.id);
                          }
                          return next;
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-card-border accent-gold"
                    />
                    Select all cards in this live
                  </div>
                  <ul className="divide-y divide-card-border border-t border-card-border">
                    {cards.map((s) => {
                      const color = ownerColor(s.ownerTag, settings.ownerLabels);
                      return (
                        <li key={s.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm", color?.row)}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${s.cardName}`}
                            checked={selected.has(s.id)}
                            onChange={() => toggle(s.id)}
                            className="h-4 w-4 rounded border-card-border accent-gold"
                          />
                          <SaleThumb image={s.image} name={s.cardName} />
                          <span className="min-w-0 basis-[calc(100%-2rem)] flex-1 sm:min-w-40 sm:basis-0">
                            <span className={cn("inline-block max-w-full truncate rounded-md px-2 py-0.5 align-middle font-medium", color?.name)}>{s.cardName}</span>
                          </span>
                          <span className="font-medium">{formatCurrency(s.amount)}</span>
                          {payBadge(s)}
                          {cardPayButton(s)}
                          {planControls(s)}
                          <label className="flex items-center gap-1.5 text-xs text-foreground-muted">
                            <input
                              type="checkbox"
                              checked={s.forShipping}
                              disabled={pending}
                              onChange={(e) => run(() => setSalesForShipping([s.id], e.target.checked))}
                              className="h-3.5 w-3.5 rounded border-card-border accent-gold"
                            />
                            For shipping
                          </label>
                          <button
                            type="button"
                            aria-label={`Delete ${s.cardName}`}
                            disabled={pending}
                            onClick={async () => {
                              if (await confirm({ title: "Delete card?", message: `Remove ${s.cardName} (${formatCurrency(s.amount)}) from ${customer.name}'s account?`, confirmLabel: "Delete", tone: "danger" }))
                                run(() => deleteSale(s.id));
                            }}
                            className="rounded p-1 text-foreground-muted hover:text-sold disabled:opacity-30"
                          >
                            <Trash2 size={14} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <LiveFooter cards={cards.map((x) => ({ amount: x.amount, paid: paidOf(x.id), consignment: settings.ownerLabels.find((o) => o.code === x.ownerTag)?.consignment === true }))} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Shipped / handed over - one table per live */}
      <section className={panel}>
        <h3 className="mb-3 font-semibold">
          Shipped <span className="text-sm font-normal text-foreground-muted">· {shippedCards.length} card{shippedCards.length === 1 ? "" : "s"} sent or handed over</span>
        </h3>
        {shippedCards.length === 0 ? (
          <p className="py-6 text-center text-sm text-foreground-muted">Nothing shipped yet.</p>
        ) : (
          <div className="space-y-4">
            {shippedByLive.map(({ live, cards }) => (
              <div key={live.id} className="overflow-hidden rounded-xl border border-card-border">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-foreground/5 px-3 py-2.5 text-sm">
                  <span>
                    <span className="font-semibold">{live.liveDate}</span> · {live.title}{" "}
                    <span className="text-xs text-foreground-muted">
                      · {cards.length} card{cards.length === 1 ? "" : "s"} · {formatCurrency(cards.reduce((n, x) => n + x.amount, 0))}
                    </span>
                  </span>
                  {paidControl(live.id, cards)}
                </div>
                <ul className="divide-y divide-card-border border-t border-card-border">
                  {cards.map((c) => (
                    <ShippedRow key={c.id} s={c} />
                  ))}
                </ul>
                <LiveFooter cards={cards.map((x) => ({ amount: x.amount, paid: paidOf(x.id), consignment: settings.ownerLabels.find((o) => o.code === x.ownerTag)?.consignment === true }))} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Payments */}
      <section className={panel}>
        <h3 className="mb-3 font-semibold">Payments</h3>
        <form onSubmit={submitPayment} className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <div className="col-span-2 sm:col-span-1">
            <label className={label}>For live</label>
            <Select value={pay.liveId} onChange={(e) => setPay({ ...pay, liveId: e.target.value })}>
              <option value="">Any (oldest first)</option>
              {lives
                .filter((l) => sales.some((s) => s.liveId === l.id))
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
            </Select>
          </div>
          <div className="col-span-1">
            <label className={label}>Amount</label>
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} placeholder="0" />
          </div>
          <div>
            <label className={label}>Method</label>
            <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value as "GCASH" | "MARIBANK" })}>
              <option value="GCASH">GCash</option>
              <option value="MARIBANK">Maribank</option>
            </Select>
          </div>
          <div>
            <label className={label}>For</label>
            <Select value={pay.purpose} onChange={(e) => setPay({ ...pay, purpose: e.target.value as "CARDS" | "SHIPPING" })}>
              <option value="CARDS">Cards</option>
              <option value="SHIPPING">Shipping fee (prepaid)</option>
            </Select>
          </div>
          <div>
            <label className={label}>Date</label>
            <Input type="date" value={pay.paidOn} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className={label}>Note</label>
            <Input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} placeholder="optional" maxLength={300} />
          </div>
          <div className="col-span-2 flex items-end sm:col-span-1">
            <Button type="submit" variant="gold" className="w-full" disabled={pending}>
              Record payment
            </Button>
          </div>
        </form>

        {payments.length > 0 && (
          <ul className="mt-4 divide-y divide-card-border border-t border-card-border text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="w-24 text-foreground-muted">{p.paidOn}</span>
                <span className="font-medium">{formatCurrency(p.amount)}</span>
                <Badge tone="neutral">{p.method === "GCASH" ? "GCash" : "Maribank"}</Badge>
                {p.purpose === "SHIPPING" && <Badge tone="gold">Shipping prepaid</Badge>}
                {p.purpose === "CARDS" && (
                  <select
                    aria-label="This payment applies to"
                    value={p.liveId ?? ""}
                    disabled={pending}
                    onChange={(e) => run(() => setPaymentLive(p.id, e.target.value || null))}
                    className="max-w-40 truncate rounded-md border border-card-border bg-background-elevated px-1.5 py-0.5 text-xs text-foreground"
                  >
                    <option value="">Any (oldest first)</option>
                    {lives
                      .filter((l) => sales.some((x) => x.liveId === l.id) || l.id === p.liveId)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.title}
                        </option>
                      ))}
                  </select>
                )}
                {p.note && <span className="min-w-0 flex-1 truncate text-foreground-muted">{p.note}</span>}
                <button
                  type="button"
                  aria-label="Delete payment"
                  disabled={pending}
                  onClick={async () => {
                    if (await confirm({ title: "Delete this payment?", message: `${formatCurrency(p.amount)} on ${p.paidOn} will be removed and ${customer.name}'s balance goes back up.`, confirmLabel: "Delete payment", tone: "danger" }))
                      run(() => deletePayment(p.id));
                  }}
                  className="ml-auto rounded p-1 text-foreground-muted hover:text-sold"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AccountHistory sales={sales} lives={lives} payments={payments} />

      {/* Customer account link */}
      <section className={panel}>
        <h3 className="mb-1 font-semibold">Customer account</h3>
        <p className="mb-3 text-xs text-foreground-muted">
          Link this customer to their Hunt by Card Union account so they can sign in and see their own cards, balance and shipped status under <span className="font-medium">My Live Orders</span>. Only they can see it.
        </p>
        {linkedBuyer ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              Linked to <BuyerName handle={`@${linkedBuyer.handle.replace(/^@/, "")}`} info={{ buyerId: linkedBuyer.id, alias: linkedBuyer.alias }} /> <span className="text-foreground-muted">({linkedBuyer.fullName})</span>
            </span>
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={async () => {
                if (await confirm({ title: "Unlink this account?", message: `@${linkedBuyer.handle} will no longer see ${customer.name}'s orders.`, confirmLabel: "Unlink", tone: "danger" }))
                  run(() => linkCustomerBuyer(customer.id, null));
              }}
            >
              Unlink
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => setBuyerResults(await findBuyers(buyerQuery)));
              }}
            >
              <Input value={buyerQuery} onChange={(e) => setBuyerQuery(e.target.value)} placeholder="Search their @handle or your sub username" maxLength={40} />
              <Button type="submit" variant="outline" disabled={pending || buyerQuery.trim().length < 2}>
                Search
              </Button>
            </form>
            {buyerResults && buyerResults.length === 0 && <p className="text-sm text-foreground-muted">No accounts match that handle.</p>}
            {buyerResults && buyerResults.length > 0 && (
              <ul className="divide-y divide-card-border rounded-xl border border-card-border text-sm">
                {buyerResults.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span>
                      @{b.handle.replace(/^@/, "")} <span className="text-foreground-muted">({b.fullName})</span>
                      {b.alias && <span className="ml-1.5 rounded-full bg-gold/15 px-2 py-0.5 text-xs font-medium text-gold-ink">{b.alias}</span>}
                    </span>
                    <Button
                      variant="gold"
                      type="button"
                      className="px-3 py-1"
                      disabled={pending}
                      onClick={() =>
                        run(async () => {
                          await linkCustomerBuyer(customer.id, b.id);
                          setBuyerResults(null);
                          setBuyerQuery("");
                        })
                      }
                    >
                      Link
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Address */}
      <section className={panel}>
        <h3 className="mb-1 font-semibold">Customer &amp; address</h3>
        <p className="mb-3 text-xs text-foreground-muted">
          The region decides Luzon / Visayas / Mindanao, which sets the shipping fee. The ZIP code is only used to warn about typos.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={label}>Name</label>
            <Input value={addr.name} onChange={(e) => setAddr({ ...addr, name: e.target.value })} maxLength={120} />
          </div>
          <div>
            <label className={label}>Region</label>
            <Select value={addr.region} onChange={(e) => setAddr({ ...addr, region: e.target.value })}>
              <option value="">Not set</option>
              {REGIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className={label}>Province / City</label>
            <Input value={addr.provinceCity} onChange={(e) => setAddr({ ...addr, provinceCity: e.target.value })} placeholder="e.g. Cebu City, Cebu" maxLength={120} />
          </div>
          <div>
            <label className={label}>Barangay</label>
            <Input value={addr.barangay} onChange={(e) => setAddr({ ...addr, barangay: e.target.value })} maxLength={120} />
          </div>
          <div>
            <label className={label}>ZIP code</label>
            <Input value={addr.zip} onChange={(e) => setAddr({ ...addr, zip: e.target.value })} inputMode="numeric" maxLength={4} placeholder="4 digits" />
          </div>
          <div>
            <label className={label}>Street / house no. (optional)</label>
            <Input value={addr.street} onChange={(e) => setAddr({ ...addr, street: e.target.value })} maxLength={200} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            {group ? (
              <>
                <span className="font-medium">{ISLAND_GROUP_LABELS[group]}</span> · shipping fee{" "}
                <span className="font-semibold">{formatCurrency(shippingFeeFor(group, settings) ?? 0)}</span> per parcel
              </>
            ) : (
              <span className="text-foreground-muted">Pick a region to set the shipping fee.</span>
            )}
            {zipWarning && <span className="mt-1 block text-pending">{zipWarning}</span>}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={async () => {
                if (await confirm({ title: "Delete customer?", message: `${customer.name} will be removed. This only works for customers with no cards or payments.`, confirmLabel: "Delete", tone: "danger" }))
                  run(async () => {
                    // On success the server redirects to the customers list itself; a refusal comes back as { error }.
                    const result = await deleteCustomer(customer.id);
                    if (result?.error) setError(result.error);
                  });
              }}
            >
              Delete
            </Button>
            <Button variant="gold" type="button" disabled={pending || !dirty} onClick={() => run(() => saveCustomer(customer.id, addr))}>
              Save changes
            </Button>
          </div>
        </div>
      </section>

      <ShipDialog
        open={shipOpen}
        onClose={() => setShipOpen(false)}
        onShipped={() => setSelected(new Set())}
        customer={{ id: customer.id, name: customer.name, islandGroup: customer.islandGroup }}
        saleIds={toShip.map((s) => s.id)}
        marketplace={market.readyToShip}
        prepaidCredit={totals.prepaidShippingCredit}
        rates={settings}
      />
      {payOpen && (
        <PayDialog
          open
          onClose={() => {
            setPayOpen(false);
            setPayFromLives(false);
            setSelected(new Set());
            setTickedLives(new Set());
          }}
          customer={{ id: customer.id, name: customer.name, islandGroup: customer.islandGroup }}
          balance={totals.balance}
          rates={settings}
          live={null}
          liveDue={null}
          otherLivesDue={0}
          shippingUnpaid={Math.max(0, totals.shippingCharged - totals.shippingPaid)}
          lives={lives}
          customerLiveIds={[...new Set(sales.map((s) => s.liveId))]}
          payments={payments}
          pendingProofs={pendingProofs}
          selectedCards={(payFromLives ? livePayCards : payableSelected).map((s) => ({ id: s.id, name: s.cardName, amount: s.amount, left: leftOf(s) }))}
        />
      )}
      {payCardId && (() => {
        const card = sales.find((x) => x.id === payCardId);
        if (!card) return null;
        return (
          <CardPaymentDialog
            onClose={() => setPayCardId(null)}
            customer={{ id: customer.id, name: customer.name }}
            card={{ id: card.id, name: card.cardName, amount: card.amount, paid: paidOf(card.id), liveId: card.liveId }}
            payments={payments}
            pendingProofs={pendingProofs}
          />
        );
      })()}
      {planCardId && (() => {
        const card = sales.find((x) => x.id === planCardId);
        if (!card) return null;
        return <PlanDialog onClose={() => setPlanCardId(null)} card={{ id: card.id, name: card.cardName, amount: card.amount, paid: paidOf(card.id) }} plan={planOf(card.id)} today={todayStr} />;
      })()}
    </div>
  );
}
