"use client";

import { MouseEvent, useEffect, useRef, useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { CatalogPicker } from "@/components/CatalogPicker";
import { addSales, lookupCardNumbers, searchCatalog } from "@/app/tracker/salesActions";
import { CatalogCard, catalogCardLabel, catalogImageUrl } from "@/lib/pokemonCatalog";
import { onePieceListingTitle } from "@/lib/onepieceCatalog";
import { rowAtSpot } from "@/lib/tracker/cardNumber";
import { DraftRow, holdsName, MAX_CARDS, mergeRows, readyRows } from "@/lib/tracker/groupEntry";
import type { Lang } from "@/lib/tracker/numberLookup";
import type { CardRead, CardReader } from "@/lib/tracker/readCardNumbers";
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

/** One row per card in the photo, filled from the numbers read off it or typed; an owner and price for each, saved together. */
export function PhotoSaleDialog(props: Props) {
  if (!props.photo) return null;
  return <PhotoSaleBody {...props} photo={props.photo} />;
}

type Row = DraftRow & {
  key: number;
  /** The catalog card shown on the row. */
  card: CatalogCard | null;
  /** The number read off the photo that started the row. */
  read?: CardRead;
  matches: CatalogCard[];
  note: string | null;
  /** The seller typed, searched or tapped the card, so a new lookup must not replace it. */
  manual: boolean;
  /** The number's lookup failed, so nothing is known about it yet. */
  failed?: boolean;
  /** The number was corrected under a card the seller had chosen, until they choose again. */
  recheck?: boolean;
};
type Lookup = Awaited<ReturnType<typeof lookupCardNumbers>>;

const blankRow = (key: number): Row => ({ key, cardName: "", ownerTag: null, amount: "", catalogCardId: null, card: null, matches: [], note: null, manual: false });
const isUntouched = (r: Row) => !r.read && !r.cardName && !r.amount && !r.ownerTag;

const TIP = "Flat, no overlap, good light, no glare, up to 9 cards, fill the frame.";
const LOOKUP_FAILED = "Couldn't look the numbers up. Search for the cards by name instead.";

function CardPicture({ card, className }: { card: CatalogCard; className: string }) {
  const src = catalogImageUrl(card.image);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- catalog picture from the card image hosts
    <img src={src} alt={`${card.name}, ${card.setName} ${card.number}`} className={cn("rounded object-cover", className)} />
  ) : (
    <span className={cn("flex items-center justify-center rounded bg-foreground/5 px-1 text-center text-[11px] leading-tight text-foreground-muted", className)}>no picture</span>
  );
}

function PhotoSaleBody({ photo, onClose, onAdded, liveId, customerName, forShipping, onePiece, ownerLabels }: Props & { photo: File }) {
  const [rows, setRows] = useState<Row[]>(() => [blankRow(0)]);
  /** The rows as they are now, for work that started before the last edit. */
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  /** Only goes up: a removed row's key must not be reused, or a lookup still running for it would fill the new row. */
  const nextKey = useRef(1);
  const imageRef = useRef<HTMLImageElement>(null);
  const readerRef = useRef<CardReader | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const langRef = useRef<Lang>("en");
  const [lang, setLang] = useState<Lang>("en");
  /** What the reader is doing right now, shown to the seller; null when idle. */
  const [busy, setBusy] = useState<string | null>("Getting the number reader ready...");
  const [scanning, setScanning] = useState(true);
  const [canRead, setCanRead] = useState(false);
  const [tapping, setTapping] = useState(false);
  /** What the photo scan missed; stays while the other messages come and go. */
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [readMessage, setReadMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pickedFields = (card: CatalogCard | null) => ({
    card,
    cardName: !card ? "" : onePiece ? onePieceListingTitle({ name: card.name, number: card.number, variant: card.variant, lang: card.lang }) : catalogCardLabel(card),
    catalogCardId: !card || onePiece ? null : card.id,
    recheck: false,
  });

  /** A row after its number has been looked up; a name the seller chose or has priced stays. */
  const withLookup = (row: Row, result: Lookup["results"][number] | undefined, keepCard = row.manual || holdsName(row)): Row => {
    const matches = result?.cards ?? [];
    const next = { ...row, matches, note: result?.note ?? null, failed: !result };
    return keepCard ? next : { ...next, ...pickedFields(result?.autoFill ? matches[0] : null) };
  };

  const lookUp = async (codes: string[]): Promise<Lookup> => {
    try {
      return await lookupCardNumbers(codes, langRef.current);
    } catch {
      return { results: [], error: LOOKUP_FAILED };
    }
  };

  const addReads = async (reads: CardRead[]) => {
    const found = reads.slice(0, MAX_CARDS);
    setBusy("Looking up the cards...");
    const lookup = await lookUp(found.map((r) => r.code));
    const { dropped } = mergeRows<unknown>(rowsRef.current.filter((r) => !isUntouched(r)), reads);
    if (dropped > 0) {
      const leftOut = `${dropped} card${dropped === 1 ? " was" : "s were"} left out: one list holds at most ${MAX_CARDS}.`;
      setScanWarning((w) => (w ? `${w} ${leftOut}` : leftOut));
    }
    if (lookup.error) setReadMessage(lookup.error);
    const first = nextKey.current;
    nextKey.current += found.length;
    setRows((list) => {
      const added = found.map((read, i) => withLookup({ ...blankRow(first + i), read }, lookup.results[i]));
      return mergeRows(list.filter((r) => !isUntouched(r)), added).rows;
    });
  };

  /** Gives a misread row the number tapped at its spot. Its card came from the wrong number, so only one the seller chose stays. */
  const correctRead = async (key: number, read: CardRead) => {
    setBusy("Looking up the cards...");
    const lookup = await lookUp([read.code]);
    if (lookup.error) setReadMessage(lookup.error);
    setRows((list) => list.map((r) => (r.key === key ? withLookup({ ...r, read, recheck: r.manual && !!r.cardName }, lookup.results[0], r.manual) : r)));
  };

  /** Looks up rows again, after a failure or a change of language. False if the lookup failed. */
  const lookUpRows = async (again: Row[]) => {
    setBusy("Looking up the cards...");
    setReadMessage(null);
    const lookup = await lookUp(again.map((r) => r.read!.code));
    if (lookup.error) setReadMessage(lookup.error);
    else setRows((list) => list.map((r) => {
      const i = again.findIndex((x) => x.key === r.key);
      return i < 0 ? r : withLookup(r, lookup.results[i]);
    }));
    setBusy(null);
    return !lookup.error;
  };

  useEffect(() => {
    const abort = new AbortController();
    abortRef.current = abort;
    let gone = false;
    let url = URL.createObjectURL(photo);
    if (imageRef.current) imageRef.current.src = url;

    (async () => {
      try {
        // Loaded here so the reader is not part of the entry screen.
        const { openCardPhoto } = await import("@/lib/tracker/readCardNumbers");
        const reader = await openCardPhoto(photo, onePiece);
        if (gone) return reader.close();
        readerRef.current = reader;
        setCanRead(true);
        if (reader.preview !== photo) {
          URL.revokeObjectURL(url);
          url = URL.createObjectURL(reader.preview);
          if (imageRef.current) imageRef.current.src = url;
        }
        const { reads, failed } = await reader.scan(abort.signal, (part, parts) => setBusy(`Reading the photo, part ${part} of ${parts}...`));
        if (gone) return;
        setScanning(false);
        if (failed > 0) setScanWarning("Part of the photo couldn't be read. Check for missed cards.");
        if (reads.length > 0) await addReads(reads);
        else if (abort.signal.aborted) setReadMessage("Stopped before any number was read.");
        else setReadMessage("No card numbers were read. Tap a missed card, or search by name.");
      } catch (err) {
        console.warn("Could not read the card numbers:", err);
        if (!gone) setReadMessage("The numbers couldn't be read (the reader may not have downloaded). Search for the cards by name instead.");
      }
      if (!gone) {
        setScanning(false);
        setBusy(null);
      }
    })();

    return () => {
      gone = true;
      abort.abort();
      readerRef.current?.close();
      readerRef.current = null;
      URL.revokeObjectURL(url);
    };
    // One scan per photo: the other values are fixed while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo]);

  const changeLang = async (next: Lang) => {
    const previous = langRef.current;
    if (next === previous) return;
    langRef.current = next;
    setLang(next);
    const again = rows.filter((r) => r.read && !holdsName(r));
    if (again.length === 0 || (await lookUpRows(again))) return;
    // Nothing changed, so the toggle must not say it did.
    langRef.current = previous;
    setLang(previous);
  };

  const readTapped = async (e: MouseEvent<HTMLImageElement>) => {
    const reader = readerRef.current;
    if (!tapping || busy || pending || !reader) return;
    // The picture is letterboxed inside its box (object-contain): work out where on the photo itself the tap landed.
    const img = e.currentTarget;
    const box = img.getBoundingClientRect();
    const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const x = (e.clientX - box.left - (box.width - img.naturalWidth * scale) / 2) / (img.naturalWidth * scale);
    const y = (e.clientY - box.top - (box.height - img.naturalHeight * scale) / 2) / (img.naturalHeight * scale);
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    setTapping(false);
    setReadMessage(null);
    setBusy("Reading that spot...");
    try {
      const read = await reader.readAt(x, y);
      const listed = read && rowAtSpot(rowsRef.current, read, { x: x * reader.width, y: y * reader.height });
      if (!read) setReadMessage("No number read there. Search for that card by name instead.");
      else if (!listed) await addReads([read]);
      else if (listed.match === "same") setReadMessage(`${read.code} is already on the list.`);
      else if (listed.match === "unsure") setReadMessage(`That tap read ${read.code} where ${listed.row.read?.code} is already listed, so nothing was changed. Tap right on the number you mean, or search by name.`);
      else await correctRead(listed.row.key, read);
    } catch (err) {
      console.warn("Could not read the card number:", err);
      setReadMessage("That spot couldn't be read. Search for the card by name instead.");
    }
    setBusy(null);
  };

  const update = (key: number, change: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const addBlankRow = () => {
    const key = nextKey.current++;
    setRows((list) => [...list, blankRow(key)]);
  };
  const ready = readyRows(rows);
  const activeOwners = ownerLabels.filter((o) => o.active !== false);
  const total = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  // A stray tap outside the dialog must not throw away a typed list.
  const close = () => {
    // The cards are already on their way, so there is nothing left to discard.
    if (pending) return;
    const unsaved = scanning || rows.some((r) => r.read || r.cardName.trim() || r.amount);
    if (!unsaved || window.confirm("Discard these cards? They have not been added yet.")) onClose();
  };

  const save = () => {
    if (!ready || busy) return;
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
        <img ref={imageRef} onClick={readTapped} alt="Your photo of the cards" className={cn("max-h-72 w-full rounded-xl object-contain", tapping && "cursor-crosshair outline-2 outline-gold")} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1" role="group" aria-label="Card language">
            {(["en", "ja"] as const).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={lang === l}
                disabled={pending || (busy !== null && !scanning)}
                onClick={() => changeLang(l)}
                className={cn("rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60", lang === l ? "bg-gold text-navy-950" : "border border-card-border text-foreground-muted")}
              >
                {l === "en" ? "English" : "Japanese"}
              </button>
            ))}
          </div>
          {scanning ? (
            <Button variant="outline" type="button" onClick={() => abortRef.current?.abort()}>
              Stop reading
            </Button>
          ) : (
            <Button variant="outline" type="button" disabled={!canRead || pending || busy !== null || rows.length >= MAX_CARDS} aria-pressed={tapping} onClick={() => setTapping((t) => !t)}>
              {tapping ? "Cancel tap" : "Tap a missed card"}
            </Button>
          )}
        </div>
        <div role="status" className="text-sm">
          {busy && <p className="font-medium">{busy}</p>}
          {tapping && <p className="font-medium">Tap the number of the missed card on the photo.</p>}
          {scanWarning && <p className="text-pending">{scanWarning}</p>}
          {readMessage && <p className="text-pending">{readMessage}</p>}
        </div>
        <p className="text-xs text-foreground-muted">{TIP}</p>
        <p className="text-sm text-foreground-muted">{forShipping ? "These cards are marked for shipping." : "These cards are not marked for shipping."}</p>
        <ol className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.key} className="space-y-2 rounded-xl border border-card-border p-3">
              {r.read && (
                <>
                  <div className="flex items-start gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local crop of the photo */}
                    <img src={r.read.crop} alt={`Your photo near ${r.read.code}`} className="h-24 w-24 rounded object-cover object-bottom" />
                    {r.card && <CardPicture card={r.card} className="h-24 w-17 shrink-0" />}
                    <p className="min-w-0 text-xs text-foreground-muted">
                      {r.failed ? `Read ${r.read.code}, not looked up` : r.matches.length === 0 ? `Read ${r.read.code}, not found` : `Read ${r.read.code}`}
                      {r.recheck && <span className="block font-semibold text-pending">Number changed, check the card</span>}
                      {r.note && <span className="block font-semibold text-pending">{r.note}</span>}
                      {!r.card && !r.manual && r.matches.length > 0 && <span className="block">Tap the matching card.</span>}
                      {r.failed && (
                        <button type="button" disabled={pending || busy !== null} onClick={() => lookUpRows(rows.filter((x) => x.failed))} className="block py-1 font-semibold underline disabled:opacity-60">
                          Retry
                        </button>
                      )}
                    </p>
                  </div>
                  {r.matches.length > 0 && !(r.matches.length === 1 && r.card?.id === r.matches[0].id) && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {r.matches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          aria-pressed={r.card?.id === c.id}
                          onClick={() => update(r.key, { ...pickedFields(c), manual: true })}
                          className={cn("w-20 shrink-0 rounded-lg border p-1 text-[11px] leading-tight", r.card?.id === c.id ? "border-gold bg-gold/15" : "border-card-border")}
                        >
                          <CardPicture card={c} className="h-24 w-full" />
                          <span className="block truncate">{c.setName}</span>
                          <span className="block truncate text-foreground-muted">{c.variant ?? c.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <CatalogPicker
                    value={r.cardName}
                    onValueChange={(cardName) => update(r.key, { cardName, catalogCardId: null, card: null, manual: true, recheck: false })}
                    onPick={(c: CatalogCard) => update(r.key, { ...pickedFields(c), manual: true })}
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
        <Button variant="outline" type="button" disabled={rows.length >= MAX_CARDS} onClick={addBlankRow}>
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
            <Button variant="gold" type="button" disabled={pending || busy !== null || !ready} onClick={save}>
              {pending ? "Adding..." : `Add ${rows.length} card${rows.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
