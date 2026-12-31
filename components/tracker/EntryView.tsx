"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, KeyboardEvent, useMemo, useRef, useState, useTransition } from "react";
import { Bell, Camera, Check,ClipboardCopy, Pencil, Plus, QrCode, Trash2, Truck, UserPlus, Wallet, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { addSale, createLive, deleteLive, deleteSale, cardHistory, searchCatalog, setSalesDistributed, setSalesForShipping, setSalesOwner, updateLive, updateSale } from "@/app/tracker/salesActions";
import { notifyLiveCustomers } from "@/app/tracker/noticeActions";
import { ShipDialog } from "@/components/tracker/ShipDialog";
import { PayDialog } from "@/components/tracker/PayDialog";
import { ShippingFeeToggle } from "@/components/tracker/ShippingFeeToggle";
import { PhotoSaleDialog } from "@/components/tracker/PhotoSaleDialog";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { buildInvoiceText } from "@/lib/tracker/invoice";
import { CatalogPicker } from "@/components/CatalogPicker";
import { CatalogCard, catalogCardLabel } from "@/lib/pokemonCatalog";
import type { CardInsight } from "@/lib/tracker/wanted";
import { copyImageFromUrl, copyText } from "@/lib/tracker/clipboard";
import type { PendingProofInfo } from "@/lib/tracker/proofWarnings";
import { shippingFeeFor } from "@/lib/tracker/regions";
import { ownerColor } from "@/lib/tracker/ownerColors";
import { CustomerTotals } from "@/lib/tracker/money";
import type { TrackerCustomer, TrackerLive, TrackerPayment, TrackerSale, TrackerSettings } from "@/lib/tracker/data";
import { cn, extractErrorMessage, formatCurrency } from "@/lib/utils";
import { onePieceListingTitle } from "@/lib/onepieceCatalog";

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface Props {
  /** What the seller sells (their profile): decides which cards the card box suggests. */
  franchise?: string | null;
  liveId: string | null;
  lives: TrackerLive[];
  customers: TrackerCustomer[];
  /** Sales of the selected live only. */
  sales: TrackerSale[];
  totalsByCustomer: Record<string, CustomerTotals>;
  settings: TrackerSettings;
  /** Every payment of the ledger; the Record payment dialog shows the selected customer's. */
  payments: TrackerPayment[];
  /** Per customer, per live: cards and how much is paid (payments made for a live count there first). */
  liveBreakdown: Record<string, Record<string, { cards: number; paid: number }>>;
  /** Cards on an approved installment plan that still owe money (sale id -> unpaid). Shipping one early asks first. */
  planUnpaid: Record<string, number>;
  /** Customer proofs still waiting for review (every customer). Recording a payment by hand for the same cards asks first. */
  pendingProofs: PendingProofInfo[];
  /** Open buyer requests that may be this live's cards (sale id -> matches). */
}

export function EntryView({ franchise, liveId, lives, customers, sales, totalsByCustomer, settings, payments, liveBreakdown, planUnpaid, pendingProofs }: Props) {
  const router = useRouter();
  const confirm = useConfirm();
  // Editing a card in place, and editing the live's title/date.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ customerName: "", cardName: "", amount: "" });
  const [editLiveOpen, setEditLiveOpen] = useState(false);
  const [liveDraft, setLiveDraft] = useState({ title: "", date: "" });
  // Which customer's parcel is being marked shipped from this screen, and which cards go in it.
  const [payingId, setPayingId] = useState<string | null>(null);
  // Copied invoices leave the shipping fee out unless this is switched on.
  const [includeShipping, setIncludeShipping] = useState(false);
  const [shipping, setShipping] = useState<{ customerId: string; saleIds: string[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState("");
  const [cardName, setCardName] = useState("");
  const [amount, setAmount] = useState("");
  // "For shipping" follows the customer's existing order in this live (an order ships or doesn't, as a whole);
  // an explicit tick applies only to the name it was made for, so switching customers never carries it over.
  const [forShippingOverride, setForShippingOverride] = useState<{ key: string; value: boolean } | null>(null);
  // "ALL" | "NONE" (untagged) | an owner code
  const [ownerFilter, setOwnerFilter] = useState<string>("ALL");
  const cardRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  // Pokemon catalog suggestions for the card box. catalogId is set only while the box still holds a picked match.
  const [catalogId, setCatalogId] = useState<string | null>(null);
  // What the picked catalog card has sold for before (null = never / nothing picked).
  const [history, setHistory] = useState<CardInsight | null>(null);
  // Which of the seller's own marketplace listings of the picked card to take one off ("" = none). Ticked for them when one matches.
  const [takeFrom, setTakeFrom] = useState("");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  // The camera button: the phone's own camera hands the picture back to this input.
  const cameraRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);

  const [newLiveTitle, setNewLiveTitle] = useState("");
  const [newLiveDate, setNewLiveDate] = useState(todayLocal);
  const [showNewLive, setShowNewLive] = useState(lives.length === 0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const live = lives.find((l) => l.id === liveId) ?? null;
  const customerById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const matched = useMemo(
    () => customers.find((c) => c.name.trim().toLowerCase() === customerName.trim().toLowerCase()) ?? null,
    [customers, customerName],
  );
  const matchedTotals = matched ? totalsByCustomer[matched.id] : null;
  const nameKey = customerName.trim().toLowerCase();
  const matchedOrder = matched ? sales.filter((x) => x.customerId === matched.id && x.shipmentId === null) : [];
  const autoForShipping = matchedOrder.length > 0 && matchedOrder.some((x) => x.forShipping);
  const forShipping = forShippingOverride && forShippingOverride.key === nameKey ? forShippingOverride.value : autoForShipping;

  // Saved customers matching what's typed: names starting with it first, then names containing it. An exact match needs no suggestion.
  const suggestions = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q || customers.some((c) => c.name.toLowerCase() === q)) return [];
    const starts = customers.filter((c) => c.name.toLowerCase().startsWith(q));
    const contains = customers.filter((c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q));
    return [...starts, ...contains].slice(0, 6);
  }, [customers, customerName]);

  const pickCustomer = (c: TrackerCustomer) => {
    setCustomerName(c.name);
    setSuggestOpen(false);
    cardRef.current?.focus();
  };

  const onePiece = franchise === "one-piece";
  const pickCard = (c: CatalogCard) => {
    setCardName(onePiece ? onePieceListingTitle({ name: c.name, number: c.number, variant: c.variant, lang: c.lang }) : catalogCardLabel(c));
    // Sales history is kept for the Pokémon catalog only; a One Piece pick just fills in the name.
    setCatalogId(onePiece ? null : c.id);
    setHistory(null);
    setTakeFrom("");
    if (!onePiece) {
      cardHistory(c.id)
        .then((h) => {
          setHistory(h);
          setTakeFrom(h?.mine[0]?.id ?? "");
        })
        .catch(() => {});
    }
    amountRef.current?.focus();
  };

  const onCustomerKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!suggestOpen || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => (h + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      // Enter/Tab accept the highlighted match instead of submitting the form.
      e.preventDefault();
      pickCustomer(suggestions[Math.min(highlight, suggestions.length - 1)]);
    } else if (e.key === "Escape") {
      setSuggestOpen(false);
    }
  };

  const ownerLabels = settings.ownerLabels;
  // Owners switched off in Settings can't be picked for a NEW card. They only stay visible where they already have cards
  // (the owner filter, and the owner of a card that's already tagged).
  const activeOwners = ownerLabels.filter((o) => o.active !== false);

  // Group the live's cards by customer, in the order each customer first appeared.
  const groupSales = (list: TrackerSale[]) => {
    const map = new Map<string, TrackerSale[]>();
    for (const s of list) map.set(s.customerId, [...(map.get(s.customerId) ?? []), s]);
    return [...map.entries()].map(([customerId, items]) => ({
      customerId,
      items,
      subtotal: items.reduce((sum, i) => sum + i.amount, 0),
    }));
  };
  // Invoices always use ALL of a customer's cards in the live; the owner filter only changes what's listed.
  const allGroups = useMemo(() => groupSales(sales), [sales]);
  const filteredSales = useMemo(
    () => sales.filter((s) => (ownerFilter === "ALL" ? true : ownerFilter === "NONE" ? s.ownerTag === null : s.ownerTag === ownerFilter)),
    [sales, ownerFilter],
  );
  const groups = useMemo(() => groupSales(filteredSales), [filteredSales]);
  const liveTotal = allGroups.reduce((sum, g) => sum + g.subtotal, 0);
  const filteredTotal = groups.reduce((sum, g) => sum + g.subtotal, 0);
  const filterOptions = [
    { id: "ALL", label: "All", count: sales.length },
    ...ownerLabels
      .filter((o) => o.active !== false || sales.some((s) => s.ownerTag === o.code))
      .map((o) => ({ id: o.code, label: o.name, count: sales.filter((s) => s.ownerTag === o.code).length })),
    { id: "NONE", label: "Unassigned", count: sales.filter((s) => s.ownerTag === null).length },
  ];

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

  // The owner is chosen at the moment of adding (an "Add for ..." button, or pressing the owner's letter
  // in the Amount field) - there is deliberately no remembered owner that could be left on the wrong one.
  const submitSale = (e: FormEvent) => {
    e.preventDefault();
    setError("Choose who owns this card - tap " + activeOwners.map((o) => o.name).join(" or ") + " below.");
  };

  const addCard = (ownerTag: string) => {
    if (!liveId) return setError("Create or pick a live first.");
    const value = Number(amount);
    if (!customerName.trim()) return setError("Enter the customer's name.");
    if (!cardName.trim()) return setError("Enter the card name.");
    if (amount.trim() === "" || !Number.isFinite(value) || value < 0) return setError("Enter a valid amount.");
    run(async () => {
      const result = await addSale({ liveId, customerName, cardName, amount: value, forShipping, ownerTag, catalogCardId: catalogId, takeFromListingId: takeFrom || null });
      setNotice([result.newCustomer ? `Added new customer ${customerName.trim()}.` : null, result.listingNote ?? null].filter(Boolean).join(" ") || null);
      setTakeFrom("");
      setCardName("");
      setCatalogId(null);
      setHistory(null);
      setAmount("");
      cardRef.current?.focus();
    });
  };

  const startEdit = (sale: TrackerSale) => {
    setError(null);
    setDraft({ customerName: customerById.get(sale.customerId)?.name ?? "", cardName: sale.cardName, amount: String(sale.amount) });
    setEditingId(sale.id);
  };

  const saveEdit = (sale: TrackerSale) => {
    const value = Number(draft.amount);
    if (!draft.customerName.trim()) return setError("Enter the customer's name.");
    if (!draft.cardName.trim()) return setError("Enter the card name.");
    if (draft.amount.trim() === "" || !Number.isFinite(value) || value < 0) return setError("Enter a valid amount.");
    run(async () => {
      await updateSale(sale.id, { cardName: draft.cardName, amount: value, forShipping: sale.forShipping, customerName: draft.customerName });
      setEditingId(null);
    });
  };

  const submitLiveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!live) return;
    run(async () => {
      await updateLive(live.id, liveDraft.title, liveDraft.date);
      setEditLiveOpen(false);
    });
  };

  const submitLive = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const id = await createLive(newLiveTitle, newLiveDate);
      setNewLiveTitle("");
      setShowNewLive(false);
      router.replace(`/tracker?live=${id}`);
    });
  };

  const qrLinks = [
    { label: "GCash", url: settings.gcashQrUrl ?? "" },
    { label: "Maribank", url: settings.maribankQrUrl ?? "" },
  ].filter((q) => q.url);

  // Copies the QR as an image to paste into the chat; if the browser blocks that, copies the link instead and says so.
  const copyQr = async (key: string, label: string, url: string) => {
    if (await copyImageFromUrl(url)) {
      setCopiedKey(key);
    } else if (await copyText(url)) {
      setCopiedKey(key);
      setNotice("Couldn't copy the " + label + " QR as an image here, so its link was copied instead.");
    } else {
      setError("Couldn't copy the " + label + " QR.");
    }
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000);
  };

  // What the invoice needs beyond the customer's totals: how much of THIS live is already paid, what's still owed on their other lives, and any unpaid shipping fees.
  const invoiceBalances = (customerId: string, items: TrackerSale[]) => {
    const byLive = liveBreakdown[customerId] ?? {};
    const totals = totalsByCustomer[customerId];
    return {
      livePaid: liveId ? (byLive[liveId]?.paid ?? 0) : 0,
      otherLivesDue: Object.entries(byLive)
        .filter(([id]) => id !== liveId)
        .reduce((sum, [, b]) => sum + Math.max(0, b.cards - b.paid), 0),
      shippingUnpaid: totals ? Math.max(0, totals.shippingCharged - totals.shippingPaid) : 0,
      awaitingShipThisLive: items.filter((i) => i.forShipping && i.shipmentId === null).length,
    };
  };

  const invoiceFor = (customerId: string, items: TrackerSale[]): string | null => {
    const customer = customerById.get(customerId);
    const totals = totalsByCustomer[customerId];
    if (!customer || !totals || !live) return null;
    return buildInvoiceText({
      customerName: customer.name,
      liveTitle: live.title,
      cards: items.map((i) => ({ cardName: i.cardName, amount: i.amount })),
      totals,
      ...invoiceBalances(customerId, items),
      shippingFee: shippingFeeFor(customer.islandGroup, settings),
      islandGroup: customer.islandGroup,
      address: customer.address,
      showAddress: settings.showAddressOnInvoice,
      paymentInstructions: settings.paymentInstructions,
      qrLinks: qrLinks,
      includeShipping,
    });
  };

  const copy = async (key: string, text: string | null) => {
    if (!text) return;
    const ok = await copyText(text);
    setCopiedKey(ok ? key : null);
    if (!ok) setError("Couldn't copy - your browser blocked clipboard access.");
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000);
  };

  // "Your invoice is ready": tells the LINKED customers of this live in the app and by email. A dry run first, so you
  // can see who will be told before anything is sent.
  const notifyLive = () => {
    if (!liveId || !live) return;
    run(async () => {
      const preview = await notifyLiveCustomers({ liveId, dryRun: true });
      if (preview.error) return setError(preview.error);
      const extras = [
        preview.unchanged > 0 ? `${preview.unchanged} already told, nothing changed` : null,
        preview.paidUp > 0 ? `${preview.paidUp} fully paid` : null,
        preview.unlinked.length > 0 ? `${preview.unlinked.length} not linked to an account (${preview.unlinked.join(", ")}) - copy their invoice instead` : null,
      ].filter(Boolean);
      if (preview.notified === 0) {
        setNotice("Nobody to notify. " + (extras.length > 0 ? extras.join(" · ") + "." : ""));
        return;
      }
      const ok = await confirm({
        title: `Notify ${preview.notified} customer${preview.notified === 1 ? "" : "s"}?`,
        message: `${preview.notified} linked customer${preview.notified === 1 ? "" : "s"} will get a notification and an email that their invoice for ${live.title} is ready.${extras.length > 0 ? " Not included: " + extras.join(" · ") + "." : ""}`,
        confirmLabel: "Send",
      });
      if (!ok) return;
      const result = await notifyLiveCustomers({ liveId });
      if (result.error) return setError(result.error);
      setNotice(`Notified ${result.notified} customer${result.notified === 1 ? "" : "s"} (${result.emailed} emailed).`);
    });
  };

  const notifyOne = (customerId: string, name: string) => {
    if (!liveId) return;
    run(async () => {
      const result = await notifyLiveCustomers({ liveId, customerId });
      if (result.error) return setError(result.error);
      if (result.notified > 0) setNotice(`Notified ${name} (${result.emailed > 0 ? "notification + email" : "notification only - no email on their account"}).`);
      else if (result.paidUp > 0) setNotice(`${name} has nothing left to pay on this live.`);
      else setNotice(`${name} isn't linked to an account.`);
    });
  };

  // Ask before sending a card that's on an installment plan and still owes money. Nothing is blocked.
  const confirmPlanGo = async (cards: TrackerSale[]): Promise<boolean> => {
    const owing = cards.filter((c) => (planUnpaid[c.id] ?? 0) > 0);
    if (owing.length === 0) return true;
    const owed = owing.reduce((n, c) => n + (planUnpaid[c.id] ?? 0), 0);
    return confirm({
      title: "Send before it's fully paid?",
      message: `${owing.length} of these cards ${owing.length === 1 ? "is" : "are"} only partly paid or on an installment plan and still owe ${formatCurrency(owed)} (${owing.map((c) => c.cardName).join(", ")}). Ship or hand over anyway?`,
      confirmLabel: "Send anyway",
      tone: "danger",
    });
  };

  const copyAll = () =>
    copy(
      "all",
      allGroups
        .map((g) => invoiceFor(g.customerId, g.items))
        .filter(Boolean)
        .join("\n\n----------\n\n"),
    );

  return (
    <div className="space-y-5">
      {/* Live picker */}
      <div className="rounded-2xl border border-card-border bg-card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">Live</label>
            <Select
              value={liveId ?? ""}
              disabled={lives.length === 0}
              onChange={(e) => router.replace(`/tracker?live=${e.target.value}`)}
            >
              {lives.length === 0 && <option value="">No lives yet</option>}
              {lives.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title} ({l.liveDate})
                </option>
              ))}
            </Select>
          </div>
          <Button variant="outline" type="button" onClick={() => setShowNewLive((v) => !v)}>
            <Plus size={14} /> New live
          </Button>
          {live && (
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setLiveDraft({ title: live.title, date: live.liveDate });
                setEditLiveOpen((v) => !v);
              }}
            >
              <Pencil size={14} /> Edit live
            </Button>
          )}
          {live && (
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={async () => {
                const ok = await confirm({
                  title: "Delete this live?",
                  message: `"${live.title}" and its ${sales.length} card${sales.length === 1 ? "" : "s"} (${formatCurrency(liveTotal)}) will be removed. Customers and payments stay, but those customers' balances go down by the removed cards. This can't be undone.`,
                  confirmLabel: "Delete live",
                  tone: "danger",
                });
                if (!ok) return;
                run(async () => {
                  const result = await deleteLive(live.id);
                  if (result?.error) return setError(result.error);
                  router.replace("/tracker");
                });
              }}
            >
              <Trash2 size={14} /> Delete live
            </Button>
          )}
        </div>
        {editLiveOpen && live && (
          <form onSubmit={submitLiveEdit} className="mt-3 flex flex-wrap items-end gap-3 border-t border-card-border pt-3">
            <div className="min-w-48 flex-1">
              <label className="mb-1 block text-xs text-foreground-muted">Title</label>
              <Input value={liveDraft.title} onChange={(e) => setLiveDraft({ ...liveDraft, title: e.target.value })} maxLength={120} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-foreground-muted">Date</label>
              <Input type="date" value={liveDraft.date} onChange={(e) => setLiveDraft({ ...liveDraft, date: e.target.value })} />
            </div>
            <Button type="submit" variant="gold" disabled={pending}>
              Save
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditLiveOpen(false)}>
              Cancel
            </Button>
          </form>
        )}
        {showNewLive && (
          <form onSubmit={submitLive} className="mt-3 flex flex-wrap items-end gap-3 border-t border-card-border pt-3">
            <div className="min-w-48 flex-1">
              <label className="mb-1 block text-xs text-foreground-muted">Title</label>
              <Input value={newLiveTitle} onChange={(e) => setNewLiveTitle(e.target.value)} placeholder="e.g. Friday night live" maxLength={120} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-foreground-muted">Date</label>
              <Input type="date" value={newLiveDate} onChange={(e) => setNewLiveDate(e.target.value)} />
            </div>
            <Button type="submit" variant="gold" disabled={pending}>
              Create live
            </Button>
          </form>
        )}
      </div>

      {error && <p className="rounded-lg border border-sold/30 bg-sold-bg px-3 py-2 text-sm text-sold">{error}</p>}
      {notice && !error && <p className="text-sm text-available">{notice}</p>}

      {/* Rapid entry */}
      {live ? (
        <form onSubmit={submitSale} className="rounded-2xl border border-card-border bg-card p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.2fr_1.6fr_0.8fr]">
            <div>
              <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">Customer</label>
              <div className="relative">
                <Input
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    setSuggestOpen(true);
                    setHighlight(0);
                  }}
                  onFocus={() => setSuggestOpen(true)}
                  onBlur={() => setSuggestOpen(false)}
                  onKeyDown={onCustomerKeyDown}
                  placeholder="Type a name"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={suggestOpen && suggestions.length > 0}
                  aria-autocomplete="list"
                  maxLength={120}
                />
                {suggestOpen && suggestions.length > 0 && (
                  <ul role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-card-border bg-background-elevated shadow-xl">
                    {suggestions.map((c, i) => {
                      const balance = totalsByCustomer[c.id]?.balance ?? 0;
                      return (
                        <li
                          key={c.id}
                          role="option"
                          aria-selected={i === highlight}
                          // mousedown (not click) so it fires before the input's blur closes the list.
                          onMouseDown={(e) => {
                            e.preventDefault();
                            pickCustomer(c);
                          }}
                          onMouseEnter={() => setHighlight(i)}
                          className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ${i === highlight ? "bg-gold/15" : ""}`}
                        >
                          <span className="truncate">{c.name}</span>
                          {balance > 0 && <span className="shrink-0 text-xs text-pending">owes {formatCurrency(balance)}</span>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">Card</label>
              <CatalogPicker
                inputRef={cardRef}
                value={cardName}
                onValueChange={(v) => {
                  setCardName(v);
                  setCatalogId(null);
                  setHistory(null);
                }}
                onPick={pickCard}
                search={searchCatalog}
                placeholder={onePiece ? "Card name - search One Piece cards (e.g. luffy OP01, add JP for Japanese)" : "Card name - search Pokémon cards (add JP for Japanese)"}
              />
              {catalogId && history && (
                <p className="mt-1 text-xs text-foreground-muted">
                  {history.sales ? (
                    <>
                      Sold {history.sales.count}× in your lives
                      {history.sales.last && <> · last {formatCurrency(history.sales.last.amount)} ({history.sales.last.date.slice(0, 10)})</>}
                      {history.sales.count > 1 && <> · avg {formatCurrency(history.sales.average)} · {formatCurrency(history.sales.min)}–{formatCurrency(history.sales.max)}</>}
                    </>
                  ) : (
                    "Not sold in your lives yet"
                  )}
                  {history.listed && <> · on the marketplace from {formatCurrency(history.listed.lowest)}{history.listed.count > 1 ? ` (${history.listed.count} listed)` : ""}</>}
                </p>
              )}
              {catalogId && history && history.mine.length > 0 && (
                <div className="mt-2 space-y-1 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={takeFrom !== ""}
                      onChange={(e) => setTakeFrom(e.target.checked ? history.mine[0].id : "")}
                      className="h-4 w-4 rounded border-card-border accent-gold"
                    />
                    <span>
                      Also take 1 off my marketplace listing
                      <span className="text-foreground-muted"> - marks it sold out if it is the last one</span>
                    </span>
                  </label>
                  {takeFrom !== "" && history.mine.length > 1 && (
                    <select
                      value={takeFrom}
                      onChange={(e) => setTakeFrom(e.target.value)}
                      aria-label="Which of your listings to take one off"
                      className="w-full rounded-md border border-card-border bg-background-elevated px-2 py-1.5 text-base outline-none focus:border-gold sm:text-xs"
                    >
                      {history.mine.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title} - {formatCurrency(m.price)} - {m.available} in stock
                        </option>
                      ))}
                    </select>
                  )}
                  {takeFrom !== "" && history.mine.length === 1 && (
                    <p className="text-xs text-foreground-muted">
                      {history.mine[0].title} - {formatCurrency(history.mine[0].price)} - {history.mine[0].available} in stock
                    </p>
                  )}
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">Amount (PHP)</label>
              <Input
                ref={amountRef}
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  // digits and a single decimal point only
                  const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                  const firstDot = cleaned.indexOf(".");
                  setAmount(firstDot === -1 ? cleaned : cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, ""));
                }}
                onKeyDown={(e) => {
                  // Typing an owner's letter (A / S) in the amount adds the card for that owner.
                  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
                  const owner = activeOwners.find((o) => o.code.length === 1 && /[A-Z]/.test(o.code) && o.code === e.key.toUpperCase());
                  if (owner) {
                    e.preventDefault();
                    addCard(owner.code);
                  }
                }}
                placeholder="0"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={forShipping}
                  onChange={(e) => setForShippingOverride({ key: nameKey, value: e.target.checked })}
                  className="h-4 w-4 rounded border-card-border accent-gold"
                />
                For shipping
              </label>
              {customerName.trim() &&
                (matched ? (
                  <span className="text-foreground-muted">
                    Balance:{" "}
                    <span className={matchedTotals && matchedTotals.balance > 0 ? "font-semibold text-pending" : "font-semibold text-available"}>
                      {formatCurrency(matchedTotals?.balance ?? 0)}
                    </span>
                  </span>
                ) : (
                  <Badge tone="gold">
                    <UserPlus size={12} className="mr-1" /> New customer
                  </Badge>
                ))}
            </div>
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                if (!customerName.trim()) return setError("Enter the customer's name first, then take the photo.");
                setError(null);
                cameraRef.current?.click();
              }}
            >
              <Camera size={14} /> Camera
            </Button>
            {/* `capture` opens the camera on a phone; a computer shows the file picker instead. */}
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                setPhoto(e.target.files?.[0] ?? null);
                // Cleared so the same picture can be chosen again.
                e.target.value = "";
              }}
            />
          </div>
          <div className="mt-3 border-t border-card-border pt-3">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Add card for owner">
              <span className="text-sm text-foreground-muted">Add card for:</span>
              {activeOwners.length === 0 && <span className="text-sm text-pending">No owner is switched on - turn one on in Settings.</span>}
              {activeOwners.map((o) => (
                <button
                  key={o.code}
                  // type="button", not "submit": otherwise pressing Enter in a text field would silently click the FIRST owner's button.
                  type="button"
                  disabled={pending}
                  onClick={() => addCard(o.code)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold shadow-sm transition-colors disabled:opacity-60",
                    ownerColor(o.code, ownerLabels)?.button ?? "bg-gold text-navy-950",
                  )}
                >
                  <Plus size={14} /> {o.name}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-foreground-muted">
              Tip: after typing the amount, press {activeOwners.filter((o) => o.code.length === 1 && /[A-Z]/.test(o.code)).map((o) => o.code).join(" or ") || "an owner button"} to add it for that owner.
            </p>
          </div>
        </form>
      ) : (
        <p className="rounded-2xl border border-dashed border-card-border py-10 text-center text-sm text-foreground-muted">
          Create your first live above to start entering sales.
        </p>
      )}

      {live && (
        <PhotoSaleDialog
          photo={photo}
          onClose={() => setPhoto(null)}
          onAdded={(message) => {
            setPhoto(null);
            setError(null);
            setNotice(message);
          }}
          liveId={live.id}
          customerName={customerName}
          forShipping={forShipping}
          onePiece={onePiece}
          ownerLabels={ownerLabels}
        />
      )}

      {/* This live's sales */}
      {live && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {live.title}{" "}
              <span className="text-sm font-normal text-foreground-muted">
                · {allGroups.length} customers · {sales.length} cards · {formatCurrency(liveTotal)}
                {ownerFilter !== "ALL" && <> · showing {filteredSales.length} ({formatCurrency(filteredTotal)})</>}
              </span>
            </h2>
            <div className="flex flex-wrap gap-2">
              {qrLinks.map((q) => (
                <Button key={q.label} variant="outline" type="button" onClick={() => copyQr("qr-" + q.label, q.label, q.url)}>
                  <QrCode size={14} /> {copiedKey === "qr-" + q.label ? "Copied!" : "Copy " + q.label + " QR"}
                </Button>
              ))}
              {allGroups.length > 0 && (
                <Button variant="outline" type="button" disabled={pending} onClick={notifyLive} title="Tell linked customers their invoice is ready (notification + email)">
                  <Bell size={14} /> Notify customers
                </Button>
              )}
              {allGroups.length > 0 && <ShippingFeeToggle on={includeShipping} onChange={setIncludeShipping} />}
              {allGroups.length > 0 && (
                <Button variant="outline" type="button" onClick={copyAll}>
                  <ClipboardCopy size={14} /> {copiedKey === "all" ? "Copied!" : "Copy all invoices"}
                </Button>
              )}
            </div>
          </div>

          {sales.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter cards by owner">
              {filterOptions.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOwnerFilter(f.id)}
                  aria-pressed={ownerFilter === f.id}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm transition-colors",
                    ownerColor(f.id, ownerLabels)
                      ? ownerFilter === f.id
                        ? ownerColor(f.id, ownerLabels)!.chipOn
                        : ownerColor(f.id, ownerLabels)!.chipOff
                      : ownerFilter === f.id
                        ? "border-gold bg-gold/10 font-medium"
                        : "border-card-border text-foreground-muted hover:text-foreground",
                  )}
                >
                  {f.label} <span className="text-xs text-foreground-muted">{f.count}</span>
                </button>
              ))}
            </div>
          )}

          {groups.length === 0 && (
            <p className="rounded-2xl border border-dashed border-card-border py-10 text-center text-sm text-foreground-muted">
              {sales.length === 0 ? "No cards entered for this live yet." : "No cards match this owner filter."}
            </p>
          )}

          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,36rem),1fr))] items-start gap-3">
          {groups.map((g) => {
            const customer = customerById.get(g.customerId);
            const totals = totalsByCustomer[g.customerId];
            // This live's for-shipping cards of this customer that haven't gone out yet (all of them, ignoring the owner filter).
            const readyToShip = sales.filter((x) => x.customerId === g.customerId && x.forShipping && x.shipmentId === null);
            const shippedCount = sales.filter((x) => x.customerId === g.customerId && x.shipmentId !== null).length;
            // The whole order (all of this customer's cards in this live) - shipping and handing over are decided per order, not per card.
            const orderCards = sales.filter((x) => x.customerId === g.customerId);
            const unshippedCards = orderCards.filter((x) => x.shipmentId === null);
            const shipWholeOrder = unshippedCards.length > 0 && unshippedCards.every((x) => x.forShipping);
            const toHandOver = unshippedCards.filter((x) => !x.forShipping && x.distributedAt === null);
            const livePay = liveId ? liveBreakdown[g.customerId]?.[liveId] : undefined;
            const liveDue = livePay ? Math.max(0, livePay.cards - livePay.paid) : g.subtotal;
            return (
              <div key={g.customerId} className="rounded-2xl border border-card-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-card-border px-4 py-3">
                  <div>
                    <Link href={`/tracker/customers/${g.customerId}`} className="font-semibold hover:text-gold">
                      {customer?.name ?? "Customer"}
                    </Link>
                    <span className="ml-2 text-sm text-foreground-muted">
                      {formatCurrency(g.subtotal)}
                      {totals && totals.balance > 0 && <> · owes {formatCurrency(totals.balance)} overall</>}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                  {livePay && liveDue <= 0 && <Badge tone="available">Paid</Badge>}
                  {livePay && liveDue > 0 && livePay.paid > 0 && (
                    <Badge tone="pending">
                      Paid {formatCurrency(livePay.paid)} · {formatCurrency(liveDue)} left
                    </Badge>
                  )}
                  {unshippedCards.length > 0 && (
                    <label className="flex items-center gap-1.5 rounded-lg border border-card-border px-2.5 py-1.5 text-sm">
                      <input
                        type="checkbox"
                        checked={shipWholeOrder}
                        disabled={pending}
                        onChange={(e) =>
                          run(() =>
                            setSalesForShipping(
                              unshippedCards.map((x) => x.id),
                              e.target.checked,
                            ),
                          )
                        }
                        className="h-4 w-4 rounded border-card-border accent-gold"
                      />
                      Ship this order
                    </label>
                  )}
                  {toHandOver.length > 0 && (
                    <Button
                      variant="outline"
                      type="button"
                      className="px-3 py-1.5"
                      disabled={pending}
                      onClick={async () => {
                        if (!(await confirmPlanGo(toHandOver))) return;
                        run(() =>
                          setSalesDistributed(
                            toHandOver.map((x) => x.id),
                            true,
                          ),
                        );
                      }}
                    >
                      Mark {toHandOver.length} distributed
                    </Button>
                  )}
                  {totals && totals.prepaidShippingCredit > 0 && <Badge tone="gold">SF paid {formatCurrency(totals.prepaidShippingCredit)}</Badge>}
                  <Button variant="outline" type="button" className="px-3 py-1.5" onClick={() => setPayingId(g.customerId)}>
                    <Wallet size={13} /> Record payment
                  </Button>
                  {customer?.buyerId ? (
                    <Button variant="outline" type="button" className="px-3 py-1.5" disabled={pending} onClick={() => notifyOne(g.customerId, customer.name)} title="Tell this customer their invoice is ready (notification + email)">
                      <Bell size={13} /> Notify
                    </Button>
                  ) : null}
                  {readyToShip.length > 0 ? (
                    <Button
                      variant="gold"
                      type="button"
                      className="px-3 py-1.5"
                      onClick={async () => (await confirmPlanGo(readyToShip)) && setShipping({ customerId: g.customerId, saleIds: readyToShip.map((x) => x.id) })}
                    >
                      <Truck size={13} /> Mark {readyToShip.length} shipped
                    </Button>
                  ) : (
                    shippedCount > 0 && (
                      <Badge tone="available">
                        <Truck size={12} className="mr-1" /> {shippedCount} shipped
                      </Badge>
                    )
                  )}
                  <Button variant="outline" type="button" className="px-3 py-1.5" onClick={() => copy(g.customerId, invoiceFor(g.customerId, sales.filter((x) => x.customerId === g.customerId)))}>
                    <ClipboardCopy size={13} /> {copiedKey === g.customerId ? "Copied!" : "Copy invoice"}
                  </Button>
                  </div>
                </div>
                <ul className="divide-y divide-card-border">
                  {g.items.map((s) => {
                    const color = ownerColor(s.ownerTag, ownerLabels);
                    if (editingId === s.id) {
                      return (
                        <li key={s.id} className="space-y-2 bg-gold/5 px-4 py-3 text-sm">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_0.6fr]">
                            <div>
                              <label className="mb-1 block text-xs text-foreground-muted">Customer</label>
                              <Input list="tracker-edit-customers" value={draft.customerName} onChange={(e) => setDraft({ ...draft, customerName: e.target.value })} maxLength={120} />
                              <datalist id="tracker-edit-customers">
                                {customers.map((c) => (
                                  <option key={c.id} value={c.name} />
                                ))}
                              </datalist>
                            </div>
                            <div>
                              <label className="mb-1 block text-xs text-foreground-muted">Card</label>
                              <Input value={draft.cardName} onChange={(e) => setDraft({ ...draft, cardName: e.target.value })} maxLength={200} />
                            </div>
                            <div>
                              <label className="mb-1 block text-xs text-foreground-muted">Amount</label>
                              <Input
                                inputMode="decimal"
                                value={draft.amount}
                                onChange={(e) => setDraft({ ...draft, amount: e.target.value.replace(/[^0-9.]/g, "") })}
                                onKeyDown={(e) => e.key === "Enter" && saveEdit(s)}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button type="button" variant="gold" className="px-3 py-1.5" disabled={pending} onClick={() => saveEdit(s)}>
                              <Check size={14} /> Save
                            </Button>
                            <Button type="button" variant="outline" className="px-3 py-1.5" onClick={() => setEditingId(null)}>
                              <X size={14} /> Cancel
                            </Button>
                            {s.shipmentId && <span className="text-xs text-foreground-muted">Shipped cards can&apos;t be moved to another customer.</span>}
                          </div>
                        </li>
                      );
                    }
                    return (
                    <li key={s.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 text-sm", color?.row)}>
                      <span className="min-w-0 basis-full flex-1 sm:min-w-40 sm:basis-0">
                        <span className={cn("inline-block max-w-full truncate rounded-md px-2 py-0.5 align-middle font-medium", color?.name ?? "text-foreground")}>{s.cardName}</span>
                        {!s.ownerTag && <span className="ml-2 text-xs text-pending">no owner</span>}
                      </span>
                      <span className="font-medium">{formatCurrency(s.amount)}</span>
                      <span className="flex items-center gap-1" role="group" aria-label={"Owner of " + s.cardName}>
                        {ownerLabels
                          .filter((o) => o.active !== false || o.code === s.ownerTag)
                          .map((o) => {
                          const c = ownerColor(o.code, ownerLabels);
                          const active = s.ownerTag === o.code;
                          return (
                            <button
                              key={o.code}
                              type="button"
                              aria-pressed={active}
                              disabled={pending}
                              onClick={() => !active && run(() => setSalesOwner([s.id], o.code))}
                              className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors", active ? c?.chipOn : c?.chipOff)}
                            >
                              {o.name}
                            </button>
                          );
                        })}
                      </span>
                      {!s.forShipping && (
                        <label className="flex items-center gap-1.5 text-xs text-foreground-muted">
                          <input
                            type="checkbox"
                            checked={s.distributedAt !== null}
                            disabled={pending}
                            onChange={(e) => run(() => setSalesDistributed([s.id], e.target.checked))}
                            className="h-3.5 w-3.5 rounded border-card-border accent-gold"
                          />
                          Distributed
                        </label>
                      )}
                      {s.shipmentId && (
                        <Badge tone="available">
                          <Truck size={12} className="mr-1" /> Shipped
                        </Badge>
                      )}
                      <button
                        type="button"
                        aria-label={`Edit ${s.cardName}`}
                        disabled={pending}
                        onClick={() => startEdit(s)}
                        className="rounded p-1 text-foreground-muted hover:text-gold disabled:opacity-30"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${s.cardName}`}
                        disabled={pending || s.shipmentId !== null}
                        onClick={() => run(() => deleteSale(s.id))}
                        className="rounded p-1 text-foreground-muted hover:text-sold disabled:opacity-30"
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
          </div>
        </div>
      )}
      {shipping && customerById.get(shipping.customerId) && (
        <ShipDialog
          open
          onClose={() => setShipping(null)}
          customer={{
            id: shipping.customerId,
            name: customerById.get(shipping.customerId)!.name,
            islandGroup: customerById.get(shipping.customerId)!.islandGroup,
          }}
          saleIds={shipping.saleIds}
          prepaidCredit={totalsByCustomer[shipping.customerId]?.prepaidShippingCredit ?? 0}
          rates={settings}
        />
      )}
      {payingId && customerById.get(payingId) && (
        <PayDialog
          open
          onClose={() => setPayingId(null)}
          customer={{
            id: payingId,
            name: customerById.get(payingId)!.name,
            islandGroup: customerById.get(payingId)!.islandGroup,
          }}
          balance={totalsByCustomer[payingId]?.balance ?? 0}
          live={live ? { id: live.id, title: live.title } : null}
          liveDue={(() => {
            const b = liveId ? liveBreakdown[payingId]?.[liveId] : undefined;
            return b ? Math.max(0, b.cards - b.paid) : null;
          })()}
          otherLivesDue={invoiceBalances(payingId, []).otherLivesDue}
          shippingUnpaid={invoiceBalances(payingId, []).shippingUnpaid}
          lives={lives}
          customerLiveIds={Object.keys(liveBreakdown[payingId] ?? {})}
          rates={settings}
          payments={payments.filter((p) => p.customerId === payingId)}
          pendingProofs={pendingProofs.filter((p) => p.customerId === payingId)}
        />
      )}
    </div>
  );
}
