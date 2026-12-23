"use client";

import { ChangeEvent, FormEvent, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Camera, Gift, ImagePlus, Minus, Package, Plus, Sparkles, X } from "lucide-react";
import { CatalogPicker } from "@/components/CatalogPicker";
import { searchOnePieceCards, searchPokemonCards } from "@/app/catalog/actions";
import { importCatalogPhoto } from "@/app/admin/cardActions";
import { onePieceListingTitle } from "@/lib/onepieceCatalog";
import { catalogImageUrl, isCatalogImage } from "@/lib/pokemonCatalog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { cn, extractErrorMessage } from "@/lib/utils";
import { checkImageTypeClientSide, ACCEPTED_IMAGE_ACCEPT_ATTR } from "@/lib/imageAccept";
import { normalizeImageFiles } from "@/lib/imageNormalize";
import { uploadSingleCardImage } from "@/lib/uploadSingleCardImage";
import { CardScannerModal } from "@/components/admin/CardScannerModal";
import { FRANCHISES, getFranchiseBySlug } from "@/lib/franchises";
import { raritiesForFranchise, DEFAULT_RARITY } from "@/lib/rarity";
import { POKEMON_TYPES } from "@/lib/pokemonType";
import { MYSTERY_CONDITION_GRADE, MYSTERY_MAX_PACKS, MYSTERY_PACK_LABEL, MYSTERY_RARITY, MYSTERY_SET_NAME } from "@/lib/mysteryPack";
import { SEALED_TYPES, SEALED_TYPE_LABELS, SEALED_CONDITION_GRADE, SEALED_RARITY, SealedType } from "@/lib/sealedType";
import { createCard, updateCard, uploadCardImages } from "@/app/admin/cardActions";
import { CardItem, ProductType, SellerProfile } from "@/types/marketplace";

type CardType = "RAW" | "GRADED";

const CONDITIONS = [
  { value: "NM", label: "Near Mint (NM)" },
  { value: "LP", label: "Lightly Played (LP)" },
  { value: "MP", label: "Moderately Played (MP)" },
  { value: "HP", label: "Highly Played (HP)" },
  { value: "DMG", label: "Damage (DMG)" },
];

const GRADERS = ["PSA", "TAG", "BECKETT", "CGC"];

const GRADE_NUMBERS = Array.from({ length: 19 }, (_, i) => (1 + i * 0.5).toString());

interface FormState {
  title: string;
  setName: string;
  price: string;
  cardType: CardType;
  condition: string;
  grader: string;
  gradeNumber: string;
  sellerHandle: string;
  sellerMessenger: string;
  isFlashSale: boolean;
  /** Pin the new listing to the top of the seller's shop (new listings only; pin or unpin later from the Inventory Manager). */
  pinned: boolean;
  /** Whether buyers can Make Offer on this listing - see cards.is_negotiable. */
  isNegotiable: boolean;
  /** Buyers can ask to pay in 2-4 weekly installments (you approve each plan). */
  allowInstallments: boolean;
  franchise: string;
  quantity: string;
  rarity: string;
  /** Pokemon TCG energy type - only meaningful/shown when franchise === "pokemon"; cleared to null otherwise. */
  pokemonType: string | null;
  /** CARD (a single card, the default) or SEALED (booster box/pack, ETB, bundle) - see lib/sealedType.ts. */
  productType: ProductType;
  /** Only meaningful/shown when productType === "SEALED"; cleared to null otherwise. */
  sealedType: SealedType | null;
}

const emptyForm: FormState = {
  title: "",
  setName: "",
  price: "",
  cardType: "RAW",
  condition: "NM",
  grader: "PSA",
  gradeNumber: "10",
  sellerHandle: "",
  sellerMessenger: "CardUnion1",
  isFlashSale: false,
  pinned: false,
  isNegotiable: true,
  allowInstallments: false,
  franchise: FRANCHISES[0].slug,
  quantity: "1",
  rarity: DEFAULT_RARITY,
  pokemonType: FRANCHISES[0].slug === "pokemon" ? POKEMON_TYPES[0] : null,
  productType: "CARD",
  sealedType: null,
};

/** Best-effort reverse-parse of a stored "Raw NM" / "PSA 10" string back into structured fields. */
function parseConditionGrade(value: string): Pick<FormState, "cardType" | "condition" | "grader" | "gradeNumber"> {
  const trimmed = value.trim();

  const rawMatch = /^raw\s*(.*)$/i.exec(trimmed);
  if (rawMatch) {
    const cond = rawMatch[1].trim().toUpperCase();
    const matched = CONDITIONS.find((c) => c.value === cond);
    return { cardType: "RAW", condition: matched ? matched.value : "NM", grader: "PSA", gradeNumber: "10" };
  }

  const gradedMatch = /^(\S+)\s+([\d.]+)/.exec(trimmed);
  if (gradedMatch) {
    const graderRaw = gradedMatch[1].toUpperCase();
    const grader = GRADERS.includes(graderRaw) ? graderRaw : graderRaw === "BGS" ? "BECKETT" : GRADERS[0];
    const numeric = Number(gradedMatch[2]);
    const gradeNumber = GRADE_NUMBERS.find((n) => Number(n) === numeric) ?? "10";
    return { cardType: "GRADED", condition: "NM", grader, gradeNumber };
  }

  return { cardType: "RAW", condition: "NM", grader: "PSA", gradeNumber: "10" };
}

function formStateFromCard(card: CardItem): FormState {
  const franchise = card.franchise ?? FRANCHISES[0].slug;
  return {
    title: card.title,
    setName: card.setName,
    price: String(card.price),
    ...parseConditionGrade(card.conditionGrade),
    sellerHandle: card.sellerHandle,
    sellerMessenger: card.sellerMessenger,
    isFlashSale: card.isFlashSale,
    pinned: false,
    isNegotiable: card.isNegotiable,
    allowInstallments: card.allowInstallments,
    franchise,
    quantity: String(card.quantity),
    // Falls back to DEFAULT_RARITY if the stored value isn't in this
    // franchise's current list (e.g. a card saved before rarity became
    // per-franchise, or moved to a franchise it doesn't fit) - keeps the
    // <select> from holding a value with no matching <option>.
    rarity: card.rarity && raritiesForFranchise(franchise).includes(card.rarity) ? card.rarity : DEFAULT_RARITY,
    pokemonType:
      franchise === "pokemon"
        ? card.pokemonType && (POKEMON_TYPES as readonly string[]).includes(card.pokemonType)
          ? card.pokemonType
          : POKEMON_TYPES[0]
        : null,
    productType: card.productType,
    sealedType:
      card.productType === "SEALED"
        ? card.sealedType && (SEALED_TYPES as readonly string[]).includes(card.sealedType)
          ? (card.sealedType as SealedType)
          : SEALED_TYPES[0]
        : null,
  };
}

interface InventoryFormProps {
  /** Present => edit an existing listing instead of creating a new one. */
  card?: CardItem;
  /** The acting admin's own seller profile - Seller Handle is locked to this (no free typing/typos) rather than a manual field. Only needed when creating (card is unset) - an edit already has its own stored sellerHandle. */
  sellerProfile?: SellerProfile | null;
  onSuccess?: () => void;
}

/** A blank new listing for this seller: their handle, and the franchise they said they sell (so a One Piece seller starts on One Piece, not Pokémon). */
function startingForm(profile: SellerProfile | null): FormState {
  const sells = getFranchiseBySlug(profile?.tags?.[0] ?? "")?.slug ?? emptyForm.franchise;
  return {
    ...emptyForm,
    sellerHandle: profile ? `@${profile.handle}` : "",
    franchise: sells,
    rarity: raritiesForFranchise(sells).includes(emptyForm.rarity) ? emptyForm.rarity : DEFAULT_RARITY,
    pokemonType: sells === "pokemon" ? POKEMON_TYPES[0] : null,
  };
}

export function InventoryForm({ card, sellerProfile = null, onSuccess }: InventoryFormProps) {
  const isEdit = Boolean(card);
  const [form, setForm] = useState<FormState>(() =>
    card
      ? formStateFromCard(card)
      : startingForm(sellerProfile),
  );
  const [images, setImages] = useState<string[]>(card?.images ?? []);
  // The catalog card picked for this listing, so the Live Tracker can show its marketplace price.
  const [catalogId, setCatalogId] = useState<string | null>(null);
  // Count of in-flight uploads, not a boolean - the live scanner lets an
  // admin confirm scan B while scan A's upload is still in flight, so a
  // single "uploading" boolean would flip back to false (re-enabling Add
  // Listing) the moment A settles even though B is still running. Every
  // upload path (the multi-file "Add" picker and the scanner) increments
  // before starting and decrements in a finally, so `uploading` below is
  // true for as long as ANY upload is outstanding.
  const [pendingUploads, setPendingUploads] = useState(0);
  const uploading = pendingUploads > 0;
  // The photo copied in from the One Piece catalog (so a re-pick can replace it, but never a photo the seller added).
  const [onePiecePhoto, setOnePiecePhoto] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  // Running record of scan uploads that failed, not a single string - a
  // later successful scan must never silently overwrite/clear an earlier
  // scan's failure, or the admin would believe every confirmed scan saved
  // when only some did. CardScannerModal already surfaces each failure
  // inline while the scanner is open (see handleScanCapture, which throws);
  // this is the page-level record that survives after the scanner closes.
  const [failedScans, setFailedScans] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  // Rarity vocabulary is per-franchise (see lib/rarity.ts) - switching
  // franchise resets the rarity choice if it doesn't exist in the new
  // franchise's list, so the form never holds an invalid combination.
  const handleFranchiseChange = (franchise: string) => {
    setForm((f) => ({
      ...f,
      franchise,
      rarity: raritiesForFranchise(franchise).includes(f.rarity) ? f.rarity : DEFAULT_RARITY,
      pokemonType: franchise === "pokemon" && f.productType === "CARD" ? (f.pokemonType ?? POKEMON_TYPES[0]) : null,
    }));
  };

  // Buttons only, no free-typing - also how 0 (an explicit "mark this sold
  // out" - see updateCard in app/admin/*Actions.ts) is reached deliberately
  // rather than by accident while typing. Can't go below however many units
  // are already claimed, same floor the server itself enforces.
  const minQuantity = card ? card.quantity - card.quantityAvailable : 1;
  const isMystery = form.productType === "MYSTERY";
  // A Fun Mystery Pack is 1-10 numbered packs; other listings have no upper limit.
  const maxQuantity = isMystery ? MYSTERY_MAX_PACKS : Infinity;
  const adjustQuantity = (delta: number) =>
    setForm((f) => ({ ...f, quantity: String(Math.min(maxQuantity, Math.max(minQuantity, (Number(f.quantity) || 0) + delta))) }));

  const handleProductTypeChange = (productType: ProductType) => {
    setForm((f) => ({
      ...f,
      productType,
      sealedType: productType === "SEALED" ? (f.sealedType ?? SEALED_TYPES[0]) : null,
      pokemonType: productType === "CARD" && f.franchise === "pokemon" ? (f.pokemonType ?? POKEMON_TYPES[0]) : null,
      // A mystery pack has 1-10 packs and is never negotiated.
      quantity: productType === "MYSTERY" ? String(Math.min(MYSTERY_MAX_PACKS, Math.max(1, Number(f.quantity) || 1))) : f.quantity,
      isNegotiable: productType === "MYSTERY" ? false : f.isNegotiable,
    }));
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const target = e.target;
    const files = target.files;
    if (!files || files.length === 0) return;
    setError(null);

    setPendingUploads((n) => n + 1);
    try {
      // Downscale/recompress (and convert HEIC/HEIF to JPEG) before the
      // format/size check - a full-resolution phone photo needs this to
      // ever fit under Vercel's 4.5MB request body limit. See
      // lib/imageNormalize.ts.
      const normalized = await normalizeImageFiles(Array.from(files));
      for (const file of normalized) {
        const typeError = checkImageTypeClientSide(file);
        if (typeError) {
          setError(typeError);
          return;
        }
      }

      // One Server Action call per file, not one call for the whole batch -
      // Vercel's 4.5MB limit is on the total request body, so bundling
      // several photos into one request could still blow past it even
      // though each individual photo now fits comfortably on its own.
      const urls: string[] = [];
      for (const file of normalized) {
        const formData = new FormData();
        formData.append("files", file);
        urls.push(...(await uploadCardImages(formData)));
      }
      setImages((prev) => [...prev, ...urls]);
    } catch (err) {
      setError(extractErrorMessage(err) ?? "Failed to upload image(s)");
    } finally {
      setPendingUploads((n) => n - 1);
      target.value = "";
    }
  };

  const removeImage = (url: string) => {
    setImages((prev) => prev.filter((u) => u !== url));
  };

  // Called from CardScannerModal's onCapture, which awaits this and - while
  // the scanner is still open - surfaces a rejection inline next to
  // Confirm/Retake (see CardScannerModal.tsx's handleConfirm). So a failure
  // here must throw, not just setError on this page's own banner, which
  // sits underneath the full-screen scanner and would be invisible until
  // the admin closes it (see finding "Important #1"). Uses the shared
  // pendingUploads counter (finding "Important #3") since the admin can
  // confirm the next scan while this one is still uploading.
  const handleScanCapture = async (file: File) => {
    setPendingUploads((n) => n + 1);
    try {
      const result = await uploadSingleCardImage(file);
      if (result.url) {
        setImages((prev) => [...prev, result.url]);
      } else {
        const message = result.error ?? "Failed to upload image";
        setFailedScans((prev) => [...prev, message]);
        throw new Error(message);
      }
    } finally {
      setPendingUploads((n) => n - 1);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    const price = Number(form.price);
    const isMysteryPack = form.productType === "MYSTERY";
    if (!form.title || (!isMysteryPack && !form.setName) || !price || !form.sellerHandle || !form.sellerMessenger) {
      setError("Fill in all required fields.");
      return;
    }

    const isSealed = form.productType === "SEALED";
    if (isSealed && !form.sealedType) {
      setError("Pick a sealed product type.");
      return;
    }

    if (isMysteryPack && !(Number(form.quantity) >= 1 && Number(form.quantity) <= MYSTERY_MAX_PACKS)) {
      setError(`A ${MYSTERY_PACK_LABEL} has 1 to ${MYSTERY_MAX_PACKS} packs.`);
      return;
    }

    const conditionGrade = isMysteryPack
      ? MYSTERY_CONDITION_GRADE
      : isSealed
      ? SEALED_CONDITION_GRADE
      : form.cardType === "RAW"
        ? `Raw ${form.condition}`
        : `${form.grader} ${form.gradeNumber}`;

    const input = {
      title: form.title,
      setName: isMysteryPack ? MYSTERY_SET_NAME : form.setName,
      price,
      conditionGrade,
      rarity: isMysteryPack ? MYSTERY_RARITY : isSealed ? SEALED_RARITY : form.rarity,
      pokemonType: !isSealed && !isMysteryPack && form.franchise === "pokemon" ? form.pokemonType : null,
      productType: form.productType,
      sealedType: isSealed ? form.sealedType : null,
      images,
      sellerHandle: form.sellerHandle,
      sellerMessenger: form.sellerMessenger,
      isFlashSale: form.isFlashSale,
      pinned: !isEdit && form.pinned,
      isNegotiable: isMysteryPack ? false : form.isNegotiable,
      allowInstallments: form.allowInstallments,
      franchise: form.franchise,
      // 0 is valid and intentional here - the stepper is the only way to
      // change this value, so there's no stray/invalid typed input to guard
      // against the way a free-text field would need.
      quantity: Math.min(maxQuantity, Math.max(minQuantity, Math.round(Number(form.quantity)) || 0)),
      catalogCardId: catalogId,
    };

    startTransition(async () => {
      try {
        const result = card ? await updateCard(card.id, input) : await createCard(input);
        if (result.error) throw new Error(result.error);
        if (!card) {
          setCatalogId(null);
          // Re-derive sellerHandle from the seller profile, same as the
          // initial mount - a bare emptyForm would blank it back to "" and
          // incorrectly show the "set up your Seller Profile" message even
          // though it's already set up.
          setForm(startingForm(sellerProfile));
          setImages([]);
          setFailedScans([]);
        }
        setSuccess(true);
        onSuccess?.();
      } catch (err) {
        setError(extractErrorMessage(err) ?? "Failed to save listing");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 rounded-2xl border border-card-border bg-card p-4 sm:grid-cols-2">
      <Field label="Title *">
        {form.franchise === "pokemon" && form.productType === "CARD" ? (
          <CatalogPicker
            value={form.title}
            onValueChange={(v) => {
              set("title", v);
              setCatalogId(null);
            }}
            onPick={(c) => {
              setCatalogId(c.id);
              setForm((f) => ({ ...f, title: `${c.name} ${c.number}`, setName: c.setName }));
              // Use the catalog picture until real photos are added (replaced by a re-pick, kept out of the way of uploads).
              const picture = catalogImageUrl(c.image, "high");
              if (picture) setImages((prev) => (prev.every(isCatalogImage) ? [picture] : prev));
            }}
            search={searchPokemonCards}
            placeholder="Type to search Pokémon cards"
            required
          />
        ) : form.franchise === "one-piece" && form.productType === "CARD" ? (
          // One Piece seller: the same kind of catalog search, fed by the OPTCG API (imported into our own table).
          <CatalogPicker
            value={form.title}
            onValueChange={(v) => set("title", v)}
            onPick={(c) => {
              setForm((f) => ({
                ...f,
                title: onePieceListingTitle({ name: c.name, number: c.number, variant: c.variant, lang: c.lang }),
                setName: c.setName,
                rarity: c.rarity && raritiesForFranchise("one-piece").includes(c.rarity) ? c.rarity : f.rarity,
              }));
              // Fill the photo from the catalog (copied into the shop's storage) unless the seller already added their own.
              if (c.image && (images.length === 0 || (onePiecePhoto && images.length === 1 && images[0] === onePiecePhoto))) {
                setPendingUploads((n) => n + 1);
                void importCatalogPhoto(c.image).then((result) => {
                  setPendingUploads((n) => n - 1);
                  if (result.url) {
                    setOnePiecePhoto(result.url);
                    setImages([result.url]);
                  }
                });
              }
            }}
            search={searchOnePieceCards}
            placeholder="Type to search One Piece cards (e.g. luffy OP01)"
            required
          />
        ) : (
          <Input value={form.title} onChange={(e) => set("title", e.target.value)} required />
        )}
      </Field>
      {!isMystery && (
        <Field label="Set Name *">
          <Input value={form.setName} onChange={(e) => set("setName", e.target.value)} required />
        </Field>
      )}
      <Field label="Price (₱) *">
        <Input type="number" min={0} step="0.01" value={form.price} onChange={(e) => set("price", e.target.value)} required />
      </Field>
      <Field label={isMystery ? `Number of packs (1-${MYSTERY_MAX_PACKS}) *` : "Quantity *"}>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => adjustQuantity(-1)}
            disabled={Number(form.quantity) <= minQuantity}
            className="h-10 w-10 shrink-0 p-0"
            aria-label="Decrease quantity"
          >
            <Minus size={16} />
          </Button>
          <div className="flex h-10 flex-1 items-center justify-center rounded-lg border border-card-border bg-background-elevated text-base font-semibold text-foreground">
            {form.quantity}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => adjustQuantity(1)}
            disabled={Number(form.quantity) >= maxQuantity}
            className="h-10 w-10 shrink-0 p-0"
            aria-label="Increase quantity"
          >
            <Plus size={16} />
          </Button>
        </div>
        {card && card.quantity - card.quantityAvailable > 0 && (
          <p className="mt-1 text-xs text-foreground-muted">
            {card.quantity - card.quantityAvailable} already claimed - can&apos;t go below that.
          </p>
        )}
        {Number(form.quantity) === 0 && (
          <p className="mt-1 text-xs text-pending">Setting this to 0 marks the listing Sold Out.</p>
        )}
      </Field>
      <Field label="Product Type *" className="sm:col-span-2">
        <div className="flex gap-2">
          {(
            [
              { key: "CARD" as const, label: "Card", icon: Sparkles },
              { key: "SEALED" as const, label: "Sealed Product", icon: Package },
              { key: "MYSTERY" as const, label: MYSTERY_PACK_LABEL, icon: Gift },
            ]
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => handleProductTypeChange(key)}
              className={cn(
                "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-medium transition-colors",
                form.productType === key
                  ? "border-gold bg-gold text-navy-950"
                  : "border-card-border text-foreground-muted hover:border-gold/50 hover:text-foreground",
              )}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      </Field>

      <Field label="Seller Handle *">
        {form.sellerHandle ? (
          <Input value={form.sellerHandle} disabled title="Set from your Seller Profile - not editable here" />
        ) : (
          <p className="rounded-lg border border-sold/40 bg-sold-bg px-3 py-2 text-sm text-sold">
            Set up your{" "}
            <Link href="/admin/profile" className="underline underline-offset-2">
              Seller Profile
            </Link>{" "}
            first - your handle is pulled from there.
          </p>
        )}
      </Field>

      <Field label="Franchise *" className="sm:col-span-2">
        <Select value={form.franchise} onChange={(e) => handleFranchiseChange(e.target.value)}>
          {FRANCHISES.map((f) => (
            <option key={f.slug} value={f.slug}>
              {f.label}
            </option>
          ))}
        </Select>
      </Field>

      {form.productType === "SEALED" && (
        <Field label="Sealed Type *" className="sm:col-span-2">
          <Select value={form.sealedType ?? SEALED_TYPES[0]} onChange={(e) => set("sealedType", e.target.value as SealedType)}>
            {SEALED_TYPES.map((t) => (
              <option key={t} value={t}>
                {SEALED_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {form.productType === "CARD" && (
        <Field label="Rarity *" className="sm:col-span-2">
          <Select value={form.rarity} onChange={(e) => set("rarity", e.target.value)}>
            {raritiesForFranchise(form.franchise).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {form.productType === "CARD" && form.franchise === "pokemon" && (
        <Field label="Type *" className="sm:col-span-2">
          <Select value={form.pokemonType ?? POKEMON_TYPES[0]} onChange={(e) => set("pokemonType", e.target.value)}>
            {POKEMON_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {form.productType === "CARD" && (
        <Field label="Card Type *" className="sm:col-span-2">
          <div className="flex gap-2">
            {(["RAW", "GRADED"] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => set("cardType", type)}
                className={cn(
                  "rounded-lg border px-4 py-2 text-sm font-medium transition-colors",
                  form.cardType === type
                    ? "border-gold bg-gold text-navy-950"
                    : "border-card-border text-foreground-muted hover:border-gold/50 hover:text-foreground",
                )}
              >
                {type === "RAW" ? "Raw" : "Graded"}
              </button>
            ))}
          </div>
        </Field>
      )}

      {form.productType === "CARD" && form.cardType === "RAW" ? (
        <Field label="Condition *" className="sm:col-span-2">
          <Select value={form.condition} onChange={(e) => set("condition", e.target.value)}>
            {CONDITIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : form.productType === "CARD" ? (
        <>
          <Field label="Grader *">
            <Select value={form.grader} onChange={(e) => set("grader", e.target.value)}>
              {GRADERS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Grade *">
            <Select value={form.gradeNumber} onChange={(e) => set("gradeNumber", e.target.value)}>
              {GRADE_NUMBERS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
        </>
      ) : null}

      <Field label="Seller Messenger Username *">
        <Input placeholder="username in m.me/username" value={form.sellerMessenger} onChange={(e) => set("sellerMessenger", e.target.value)} required />
      </Field>

      <Field label="Card Images" className="sm:col-span-2">
        <div className="flex flex-wrap gap-3">
          {images.map((url) => (
            <div key={url} className="group relative h-20 w-20 overflow-hidden rounded-lg border border-card-border">
              {/* eslint-disable-next-line @next/next/no-img-element -- uploaded to Supabase Storage, not a local asset */}
              <img src={url} alt="" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => removeImage(url)}
                aria-label="Remove image"
                className="absolute right-1 top-1 rounded-full bg-navy-950/80 p-0.5 text-ivory opacity-0 transition-opacity group-hover:opacity-100"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-card-border text-foreground-muted transition-colors hover:border-gold hover:text-gold disabled:opacity-60"
          >
            <ImagePlus size={18} />
            <span className="text-[11px]">{uploading ? "Uploading..." : "Add"}</span>
          </button>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            disabled={uploading}
            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-card-border text-foreground-muted transition-colors hover:border-gold hover:text-gold disabled:opacity-60"
          >
            <Camera size={18} />
            <span className="text-[11px]">Scan</span>
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_IMAGE_ACCEPT_ATTR}
          multiple
          onChange={handleFilesSelected}
          className="hidden"
        />
        <CardScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onCapture={handleScanCapture} />
      </Field>

      <label className="flex items-center gap-2 text-sm text-foreground-muted sm:col-span-2">
        <input
          type="checkbox"
          checked={form.isFlashSale}
          onChange={(e) => set("isFlashSale", e.target.checked)}
          className="h-4 w-4 rounded border-card-border accent-gold"
        />
        Mark as Flash Sale
      </label>

      {!isEdit && (
        <label className="flex items-center gap-2 text-sm text-foreground-muted sm:col-span-2">
          <input
            type="checkbox"
            checked={form.pinned}
            onChange={(e) => set("pinned", e.target.checked)}
            className="h-4 w-4 rounded border-card-border accent-gold"
          />
          Pin to the top of my shop - it stays first even when you add more listings
        </label>
      )}

      {!isMystery && (
        <label className="flex items-center gap-2 text-sm text-foreground-muted sm:col-span-2">
          <input
            type="checkbox"
            checked={form.isNegotiable}
            onChange={(e) => set("isNegotiable", e.target.checked)}
            className="h-4 w-4 rounded border-card-border accent-gold"
          />
          Negotiable - buyers can Make Offer on this listing
        </label>
      )}

      <label className="flex items-start gap-2 text-sm text-foreground-muted sm:col-span-2">
        <input
          type="checkbox"
          checked={form.allowInstallments}
          onChange={(e) => set("allowInstallments", e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-card-border accent-gold"
        />
        <span>
          Allow installments - a buyer can ask to pay in 2 to 4 weekly payments, within 4 weeks. You approve each plan, and the card stays reserved until it&apos;s fully paid.
        </span>
      </label>

      {error && <p className="text-sm text-sold sm:col-span-2">{error}</p>}
      {failedScans.length > 0 && (
        <p className="text-sm text-sold sm:col-span-2">
          {failedScans.length} scanned photo{failedScans.length > 1 ? "s" : ""} failed to save and{" "}
          {failedScans.length > 1 ? "aren't" : "isn't"} included above (last error: {failedScans[failedScans.length - 1]}).
        </p>
      )}
      {success && !isEdit && <p className="text-sm text-available sm:col-span-2">Listing created.</p>}

      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" variant="gold" disabled={pending || uploading}>
          {pending ? "Saving..." : isEdit ? "Save Changes" : "Add Listing"}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">
        {label}
      </label>
      {children}
    </div>
  );
}
