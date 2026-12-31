# Group Photo Card Entry (Live Tracker) — Design

> **Shipped version:** photo preview with typed entry (component `PhotoSaleDialog`).
> Card recognition is not built; it waits on about 10 real photos for the accuracy test.

## Intent / Why

After a live, the seller enters every card a customer bought one at a time on the Live Tracker entry screen: customer, card name (catalog search), amount, then an owner button. For a customer who bought many cards this is slow, repetitive typing. This feature lets the seller take **one photo of all the cards one customer bought**, have the app **recognize each card against the existing card catalog**, and then the seller only confirms each card, taps its **owner** (the existing owner tags, e.g. AC / Shane) and types its **price**. The confirmed cards are added to that customer in the current live exactly as if they had been typed in.

It must cost nothing to run: the owner has no budget for a paid AI/vision service.

## Goals

- From the Live Tracker entry screen, with a customer chosen, take or upload one photo containing several cards.
- The app finds each card in the photo and shows, per card: a crop of it, its **top 3 catalog matches** (with catalog pictures) pre-selecting the best, an owner picker, and a price box.
- The seller can correct any match (pick another of the 3, or use the normal catalog search), remove a wrongly-found card, and add a card the app missed.
- One "Add N cards" action saves all confirmed cards as normal sales for that customer in the selected live.
- Works for both franchises the app supports: Pokémon (`pokemon_catalog_cards`) and One Piece (`onepiece_catalog_cards`), using whichever the seller's franchise is (same rule as `searchCatalog`).
- No running cost: recognition runs in the seller's browser; card fingerprints are stored in the existing Supabase database.

## Non-Goals

- No paid or hosted AI/vision APIs (Claude, Gemini, Google Vision, etc.).
- No automatic saving: nothing is written until the seller presses "Add N cards".
- No price suggestion or automatic owner assignment from the photo.
- No multi-customer photos: one photo = one customer.
- The photo is not stored; it is used only for recognition in the browser.
- Not bringing back the live single-card scanner (`2026-12-23-card-scanner-design.md`), which was built and then removed on 2026-12-24.
- Not replacing manual entry: it stays as it is, and the photo scan is an addition.

## Anti-Goals

- Must never save a card the seller hasn't confirmed, or save one without an owner and a price.
- Must not slow the entry screen for sellers who never use the scan (all heavy code and the model load only when the scan is opened).
- Must not leave the seller stuck when recognition fails, the model can't load, or a card isn't in the catalog: every card row can always fall back to the normal catalog search / typed name.
- Must not change how sales, balances, invoices, shipping or owner filters work.

## Constraints

- Next.js 16 / React 19 client components for camera, detection and model inference; Server Actions for DB access (all tracker tables go through the service-role client filtered by `owner_id`; catalogs are read server-side only — RLS on, no public policies).
- Existing sale creation is `addSale` in `app/tracker/salesActions.ts` (validates owner is active, find-or-creates the customer, optional `catalogCardId` which is a FK to `pokemon_catalog_cards` only).
- Catalog pictures are remote URLs (TCGdex assets for Pokémon — `image_url` has no extension, add `/low.webp` or `/high.webp`; OPTCG API / official JP site for One Piece). Some catalog cards have no picture and so can't be matched visually.
- Supabase free plan: database size is limited (500 MB). Fingerprints must be compact (see storage below).
- Must work acceptably on a mid-range phone; the first scan downloads the model (tens of MB) and caches it.

## Approaches Considered

**A. Paid hosted AI vision (Claude) — rejected:** best recognition, but costs per photo; owner has no budget.

**B. Free-tier hosted AI (Google Gemini free tier) — rejected by owner:** free within daily limits, but owner chose a no-external-service approach.

**C. On-device OCR of the printed card number (e.g. Tesseract.js) — rejected:** free, but the set number is tiny in a group photo; sleeves and glare make it unreliable, so most cards would still need fixing by hand.

**D. Visual matching against the catalog's own pictures — chosen.** Precompute an image embedding ("fingerprint") for every catalog picture once, store them in Postgres with pgvector, and at scan time embed each card cropped from the photo in the browser and look up the nearest catalog fingerprints. Free, no limits, uses the catalog the app already has. Trade-off: same-art reprints/variants and Japanese/English versions with identical art look alike, so the right card is expected in the top 3 rather than always first; glare/sleeves/small cards reduce accuracy. Mitigated by always showing 3 choices plus search, and by the seller confirming every card.

**E. Photo as a checklist only (crops, seller types every name) — kept as the fallback** for any card that doesn't match, not as the main approach.

## How It Works (decided)

### 1. Fingerprints (one-time, re-run for new sets)
- A new script in `scripts/` (same style as `scripts/import-pokemon-catalog.mjs`) reads every catalog row with a picture from both catalog tables, downloads the picture (Pokémon: `/low.webp`), computes its embedding with **the exact same model and preprocessing the browser uses**, and upserts it. It runs on the owner's computer with the service-role key from `.env.local`.
- It is resumable: skips cards already fingerprinted with the current model version, so re-running after a new set only does the new cards. Polite to the image hosts (limited concurrency).
- New table `catalog_card_embeddings` (new migration in `supabase/`, idempotent like the others): `franchise` ('pokemon' | 'one-piece'), `card_id` (catalog id), `model` (version string), `embedding` (pgvector `halfvec`, dimension per model), primary key (`franchise`, `card_id`). Index for nearest-neighbour search (HNSW, cosine). RLS on, no policies. Enable the `vector` extension in the migration.
- A Postgres function `match_catalog_cards(p_franchise, p_embedding, p_count)` returns the nearest card ids + similarity; executable by service role only (same revoke/grant pattern as `tracker_mark_shipped`).

### 2. Model
- An image-embedding model that runs in the browser through `@huggingface/transformers` (Transformers.js, ONNX/WebAssembly, WebGPU when available), quantized to keep the download small, and runs in Node for the script from the same package. The specific model is chosen by the accuracy spike below (candidates: DINOv2-small, CLIP ViT-B/32). Model files are fetched from the Hugging Face CDN on first use and cached by the browser.
- Everything (model package, detection code) is dynamically imported only when the scan dialog opens.

### 3. Accuracy spike first
- Before building the UI, a throwaway test: fingerprint a sample of catalog cards (a few sets of each franchise), take ~10 real group photos of owned cards, and measure how often the right card is #1 and in the top 3. Use it to pick the model and the crop preprocessing. **If top-3 accuracy is clearly poor (target: right card in top 3 for at least ~8 of 10 cards in decent light), stop and report back to the owner before building the rest** — the fallback is shipping approach E only.

### 4. Finding cards in the photo
- Browser-side card detection with OpenCV.js (`@techstark/opencv-js`, used by the removed scanner; its detection code is in git history): find all card-shaped quadrilaterals (≈2.5:3.5, allowing rotation), warp each to an upright crop.
- Photo input: a file input with `capture="environment"` (take a photo, or pick one from the gallery). No live camera view for this feature. HEIC photos go through the existing HEIC conversion used elsewhere (`heic2any`).
- On the review screen the seller can **remove** a found card and **add a missed card** by dragging a box over it on the photo (that box's crop is then matched like the others) or by adding a plain row with no crop and searching by name.

### 5. Review and save
- Opened from a **"Scan group photo"** button on the entry screen's rapid-entry form; requires a live and a customer name (the customer name box stays the source of truth, same rules as typing: an unknown name becomes a new customer on save).
- Dialog, one row per detected card, in reading order (top-left to bottom-right):
  - crop of the card from the photo;
  - the 3 best matches as small catalog pictures + labels; the best is pre-selected; tapping another selects it; "Search" opens the existing `CatalogPicker` to choose any card or type a free name;
  - low-confidence matches (best similarity under a threshold) are visibly flagged "check this";
  - owner buttons (only active owners, same as today) — no default, the seller must tap one;
  - price box (same cleaning as the Amount field);
  - remove (✕).
- "Add N cards" is enabled only when every row has a card name, an owner and a valid price. It saves through a new Server Action that adds all rows for that customer and live in one call, reusing `addSale`'s validation rules (live owned, owner active, customer find-or-create, money parse) and setting `catalogCardId` for Pokémon picks. "For shipping" follows the same rule as the entry form (the customer's existing order in this live). If saving fails, nothing is half-saved (single insert of all rows).
- Card names use the same label functions as the entry form (`catalogCardLabel` for Pokémon, `onePieceListingTitle` for One Piece).
- The "take one off my marketplace listing" option from single entry is **not** offered in the group dialog (keeps the review simple).

## Left to the Builder

- The exact model and preprocessing (decided by the spike), the low-confidence threshold, and detection tuning constants.
- HNSW index parameters; whether to round/shrink embeddings further if the database size gets tight.
- Exact dialog layout and wording, in the existing navy/gold/ivory style; mobile-first since scanning happens on a phone.
- Whether WebAssembly loading needs a `next.config.ts` change.
- Loading/progress states for the first-time model download and for matching.
