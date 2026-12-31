"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { CatalogPicker } from "@/components/CatalogPicker";
import { addSales, searchCatalog } from "@/app/tracker/salesActions";
import { CatalogCard, catalogCardLabel } from "@/lib/pokemonCatalog";
import { onePieceListingTitle } from "@/lib/onepieceCatalog";
import { DraftRow, MAX_CARDS, readyRows } from "@/lib/tracker/groupEntry";
import { MAX_AMOUNT } from "@/lib/tracker/money";
import { ownerColor } from "@/lib/tracker/ownerColors";
import type { TrackerSettings } from "@/lib/tracker/data";
import { cn, extractErrorMessage, formatCurrency } from "@/lib/utils";

interface Props {
  /** The picture just taken. The dialog is open while there is one; it is never uploaded or saved. */
  photo: File | null;
  onClose: () => void;
  onAdded: (message: string) => void;
  liveId: string;
  customerName: string;
  forShipping: boolean;
  onePiece: boolean;
  ownerLabels: TrackerSettings["ownerLabels"];
}

/** Cards typed against a photo of what one customer bought: a name, owner and price for each, saved together. */
export function PhotoSaleDialog(props: Props) {
  if (!props.photo) return null;
  return <PhotoSaleBody {...props} photo={props.photo} />;
}

const blankRow = (key: number): DraftRow & { key: number } => ({ key, cardName: "", ownerTag: null, amount: "", catalogCardId: null });

function PhotoSaleBody({ photo, onClose, onAdded, liveId, customerName, forShipping, onePiece, ownerLabels }: Props & { photo: File }) {
  const [rows, setRows] = useState(() => [blankRow(0)]);
  const imageRef = useRef<HTMLImageElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const url = URL.createObjectURL(photo);
    if (imageRef.current) imageRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const update = (key: number, change: Partial<DraftRow>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const ready = readyRows(rows);
  const activeOwners = ownerLabels.filter((o) => o.active !== false);
  const total = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  // A stray tap outside the dialog must not throw away a typed list.
  const close = () => {
    // The cards are already on their way, so there is nothing left to discard.
    if (pending) return;
    const typed = rows.some((r) => r.cardName.trim() || r.amount);
    if (!typed || window.confirm("Discard these cards? They have not been added yet.")) onClose();
  };

  const save = () => {
    if (!ready) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await addSales({ liveId, customerName, forShipping, rows: ready.map(({ cardName, amount, ownerTag, catalogCardId }) => ({ cardName, amount, ownerTag, catalogCardId })) });
        onAdded(`Added ${ready.length} card${ready.length === 1 ? "" : "s"} for ${customerName.trim()}.${result.newCustomer ? " New customer." : ""}`);
      } catch (err) {
        setError(extractErrorMessage(err) ?? "Couldn't add the cards.");
      }
    });
  };

  return (
    <Modal open onClose={close} title={`Cards for ${customerName.trim()}`} className="max-w-lg">
      <div className="space-y-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the photo, never uploaded */}
        <img ref={imageRef} alt="Your photo of the cards" className="max-h-72 w-full rounded-xl object-contain" />
        <p className="text-sm text-foreground-muted">{forShipping ? "These cards are marked for shipping." : "These cards are not marked for shipping."}</p>
        <ol className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.key} className="space-y-2 rounded-xl border border-card-border p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <CatalogPicker
                    value={r.cardName}
                    onValueChange={(cardName) => update(r.key, { cardName, catalogCardId: null })}
                    onPick={(c: CatalogCard) =>
                      update(r.key, {
                        cardName: onePiece ? onePieceListingTitle({ name: c.name, number: c.number, variant: c.variant, lang: c.lang }) : catalogCardLabel(c),
                        catalogCardId: onePiece ? null : c.id,
                      })
                    }
                    search={searchCatalog}
                    placeholder={`Card ${i + 1} - type to search`}
                  />
                </div>
                {rows.length > 1 && (
                  <button type="button" aria-label={`Remove card ${i + 1}`} onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))} className="rounded-full p-2 text-foreground-muted hover:bg-foreground/10">
                    <X size={16} />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-28">
                  <Input
                    inputMode="decimal"
                    value={r.amount}
                    onChange={(e) => {
                      // digits and a single decimal point only
                      const [whole, ...rest] = e.target.value.replace(/[^0-9.]/g, "").split(".");
                      update(r.key, { amount: rest.length ? `${whole}.${rest.join("")}` : whole });
                    }}
                    placeholder="Price"
                    aria-label={`Price of card ${i + 1}`}
                  />
                </div>
                {activeOwners.map((o) => (
                  <button
                    key={o.code}
                    type="button"
                    aria-pressed={r.ownerTag === o.code}
                    onClick={() => update(r.key, { ownerTag: o.code })}
                    className={cn(
                      "rounded-lg px-3 py-2 text-sm font-semibold",
                      r.ownerTag === o.code ? (ownerColor(o.code, ownerLabels)?.button ?? "bg-gold text-navy-950") : "border border-card-border text-foreground-muted",
                    )}
                  >
                    {o.name}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ol>
        <Button variant="outline" type="button" disabled={rows.length >= MAX_CARDS} onClick={() => setRows((list) => [...list, blankRow(list[list.length - 1].key + 1)])}>
          <Plus size={14} /> Add another card
        </Button>
        {!ready && <p className="text-xs text-foreground-muted">Every card needs a name, an owner and a price of at most {formatCurrency(MAX_AMOUNT)}.</p>}
        {error && <p className="text-sm text-sold">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">{formatCurrency(total)}</span>
          <div className="flex gap-2">
            <Button variant="outline" type="button" disabled={pending} onClick={close}>
              Cancel
            </Button>
            <Button variant="gold" type="button" disabled={pending || !ready} onClick={save}>
              {pending ? "Adding..." : `Add ${rows.length} card${rows.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
