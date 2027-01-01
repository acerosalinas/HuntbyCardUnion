# Photo to cards by reading the collector number: design and build plan

Replaces the visual-matching approach in `2026-12-31-group-photo-card-entry-design.md` (owner's decision).

## Goal

Seller photographs several cards for one customer. `PhotoSaleDialog` reads each printed number in the browser, looks it up in the catalog and lists one row per card with its catalog picture. Seller picks owner and price and saves through the existing `addSales`.

Rules: free (no hosted AI); nothing saved without the seller confirming; the photo is never uploaded or stored (only the read numbers go to the server); every row can fall back to the catalog search; OCR code loads only when a photo is taken.

**Accuracy is unproven.** There are no test photos. A collector number is about 2 mm high on an 88 mm card. In a 12 MP photo of 9 cards that is roughly 20 px, which is borderline for Tesseract; more cards, sleeves, glare, foil or blur make it worse. Step 1 measures this before the feature is built.

## Approaches

| | How | For | Against |
|---|---|---|---|
| **A (recommended)** | OCR the whole photo in overlapping, upscaled tiles; regex out the numbers; tap a missed number to re-read that spot | Small; no card detection that can fail; tapping gives an exact location | Busy card art hurts reading; speed on a phone unknown |
| B | Find each card (OpenCV or own edge code), straighten it, OCR only its bottom strip | Best OCR input; gives a clean crop per card | Detection is the fragile part (overlap, sleeves, dark table); much more code |
| C | Seller taps every card number, no full-photo scan | Most reliable and fastest to compute | Not automatic, which the owner asked for |

Build A, which contains C as its rescue path. Move to B only if step 1 shows A misses the target and cropped bottom strips clearly do better.

**Earlier OpenCV scanner:** `.git` logs show a commit adding an inline fallback reason "for diagnosing on a phone", followed by its removal (`9ef929c`) and a plain camera button. That suggests it did not work reliably on a real phone, but the reason is not recorded and the old code was not inspected. Do not bring OpenCV back for A. If B is needed, read the old code with `git show 9750dcf` first. The `fs`/`crypto` aliases in `next.config.ts` are left from it; leave them.

## Flow

1. Photo taken (as today). The dialog shows it and starts reading, with progress ("part 3 of 12") and a Stop button.
2. Seller chooses **English / Japanese** (default English). Japanese printings often share the number, so this removes most ambiguity. Changing it repeats the lookup, not the OCR.
3. One row per number read, in reading order:
   - a crop of the photo around the number (so the seller can tell which physical card it is);
   - exactly one match: catalog picture and name filled in;
   - several matches: their pictures side by side, **none preselected**, the seller taps one;
   - no match: "Read 025/165, not found", with the search box empty.
4. Every row keeps the existing `CatalogPicker`, owner buttons, price and remove. "Add another card" stays.
5. Button "Tap a missed card": the next tap on the photo crops around that point, upscales it and reads it again.
6. Save is unchanged (`readyRows` then `addSales`); it is disabled while reading.

Tip shown before and after a scan: "Flat, no overlap, good light, no glare, up to 9 cards, fill the frame."

## Components

| File | Responsibility |
|---|---|
| `lib/tracker/cardNumber.ts` (new, pure) | Parse OCR words into codes; fix digit confusions; de-duplicate; reading order; tile rectangles |
| `lib/tracker/readCardNumbers.ts` (new, browser) | `await import("tesseract.js")`, one worker, draw tiles to canvas, report progress, abort, terminate on close |
| `app/tracker/salesActions.ts` | New `lookupCardNumbers(codes, lang)` |
| `lib/pokemonCatalogQuery.ts`, `lib/onepieceCatalogQuery.ts` | Exact number lookup returning `CatalogCard[]` |
| `components/tracker/PhotoSaleDialog.tsx` | Progress, crops, candidates, tap-to-read, language choice |
| `lib/tracker/groupEntry.ts` | `DraftRow` gains nothing required; crop and candidates live in dialog state |

New dependency: `tesseract.js` (pin the version). By default it fetches its worker, engine and English data from jsDelivr on first use (a few MB, size not verified). Keep the default; if third-party script on an admin screen or CDN reliability is a concern, self-host the files in `public/`.

## Reading

- Use the **original** `File`, not `normalizeImageFile`: its 1400 px limit would destroy the numbers. Convert HEIC with `heic2any` only when needed. Cap the longest side at about 4000 px.
- Tiles about 1000 px with 150 px overlap, drawn at 2x in grayscale; sparse-text mode (PSM 11); whitelist `A-Z 0-9 / -`. Tile size and scale are tuning values for step 1.
- Patterns:
  - Pokémon: `025/165`, `4/102`, `TG05/TG30`, `GG12/GG70`.
  - One Piece: `OP01-025`, `ST01-001`, `EB01-001`, `PRB01-001`, `P-001`.
- Repair `O>0`, `I/l>1`, `S>5`, `B>8` only in positions that must be digits. Never guess a different digit to force a match.
- Same code at overlapping positions is one card; same code far apart is two copies, so two rows.
- Not read: set symbols, names, set abbreviations, promo numbers without a slash. Those are added by search.

## Data model and lookup

`pokemon_catalog_cards` has `local_id`, `set_id`, `set_name`, `lang`, `set_release` but **no set total**, so `/165` cannot be matched today. The TCGdex set response the importer already fetches has `cardCount.official` (checked for `sv03.5` and Japanese `SV2a`).

New `supabase/migration_pokemon_catalog_set_total.sql`, safe to run twice:

```sql
alter table pokemon_catalog_cards add column if not exists set_official integer;
create index if not exists pokemon_catalog_cards_number_idx on pokemon_catalog_cards (lang, local_id);
```

- `scripts/import-pokemon-catalog.mjs` writes `set_official` from TCGdex `cardCount.official`; re-run for `en` and `ja`.
- **Run the migration, then the importer.** `.github/workflows/catalog-refresh.yml` runs this importer; while the column is missing it retries without `set_official`, so the refresh keeps working but stores no totals.
- The TCGplayer scripts also write `set_official` (from TCGdex, or the printed number such as `001/172`) and fill it in on rows that have none. They never change one already set.
- Meaning of `set_official`: a number is the printed total; **0 = known to have no numeric total** (promos such as `001/SV-P`), never a candidate for a read with a total; **null = unknown**, offered but blocks auto-fill.
- 0 needs evidence: letters after the slash in TCGplayer's number, a Japanese set code ending in `-P`, or a TCGdex count of 0 on a set named as promos. A bare TCGdex 0 or missing count stays null. (Checked 2027-01-01: the only sets with a count of 0 are `SV-P`, `M-P`, `mep` and Pocket's `P-A`, all promos, but other promo sets carry a count, so 0 is not a dependable marker.)

Pokémon lookup, one query per code (a single combined query could pass Supabase's 1000-row cap):

- `local_id` in the read, unpadded and zero-padded forms (`4`, `04`, `004`).
- First `set_official = total`. Only if that finds nothing, rows with `set_official` null (limit 6, flagged "set not confirmed").
- Lettered numbers (`TG05`): match `local_id` only, ignore the total.
- Newest set first, at most 6. A "set not confirmed" result is never auto-filled, even when it is the only one.
- Column missing: return "number matching isn't set up yet"; typed entry still works.

One Piece needs no migration: `card_code = 'OP01-025'` (indexed), `id like 'jp:%'` for Japanese and `not like` for English, plain printing listed first. Parallel and alternate-art versions share a code, so the seller picks.

If the chosen language has no match, show the other language's matches as a choice, not auto-filled.

The action calls `requireTrackerAdmin`, picks the franchise with `sellerFranchise` (as `searchCatalog` does) and validates with zod (at most `MAX_CARDS` codes, strict pattern). Picking a card uses the same labels and `catalogCardId` rule as the current `onPick`.

## Build plan

Before client code, read `node_modules/next/dist/docs/01-app/02-guides/lazy-loading.md`.

1. **Spike (go/no-go).** Throwaway script in a temp folder (`tesseract.js` plus the existing `sharp`), run on about 10 real phone photos from the owner: 4, 6 and 9 cards, sleeved and not, both franchises. Record cards read correctly, wrong reads and seconds; then try the browser on the owner's phone. Also try bottom-strip crops made by hand to size the gain from B. *Check:* at least 7 of 10 cards list the right card, under about 45 s for 9 cards on the phone. If not, report before continuing (options: B, or tap-only C).
2. **Parser.** `cardNumber.ts` with `tests/unit/cardNumber.test.ts` (patterns, confusions, duplicates, copies, ordering, tiles). *Check:* `npm test`.
3. **Set total.** Migration and importer change; owner runs the SQL, then `--set=sv03.5`, then full `en` and `ja`. *Check:* query shows 165 for `sv03.5`.
4. **Lookup.** Query functions and `lookupCardNumbers`. *Check:* type check, plus calls for a unique, an ambiguous, a missing and a One Piece code.
5. **Reader.** `readCardNumbers.ts`, dynamic import, abort. *Check:* `npm run build` passes under Turbopack and the OCR chunk is not loaded on the entry screen.
6. **Dialog rows.** Auto rows replace the untouched blank row and never overwrite typed ones; candidates, language, failure messages. *Check:* save 3 cards in a test live; block the CDN and confirm typed entry still works.
7. **Tap to read.** *Check:* a missed number is recovered on a phone.
8. **Phone pass and docs.** Memory use with a large photo, HEIC, Stop, closing mid-scan; README note.

If the owner cannot supply photos, steps 2 to 6 still work as an assist with typed fallback, but its usefulness is unknown until someone tries it on a phone.

## Risks

| Risk | Handling |
|---|---|
| Numbers not read (small, glare, foil, sleeve, art) | Step 1 gate; tiles and upscale; tap to read; 9-card tip; search |
| **Wrong digit that is still a real card** | Total must match; crop shown beside catalog picture; seller confirms. Not eliminated |
| Several sets or printings share a number | No preselection; pictures to tap; language choice |
| Card missed and not noticed | Row count shown next to the button ("6 cards"); seller compares with the pile |
| Slow or out of memory on mid-range phone | One worker, one tile canvas at a time, progress, Stop |
| Catalog gaps (no picture, no total, promos) | "No picture" placeholder, "set not confirmed" flag, search |
| First use needs the CDN | Clear message; typed entry unaffected |
