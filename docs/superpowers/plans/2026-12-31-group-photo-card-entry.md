# Group Photo Card Entry Implementation Plan

> **Shipped version:** photo preview with typed entry (component `PhotoSaleDialog`).
> Card recognition is not built; it waits on about 10 real photos for the accuracy test.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the Enter Sales screen, turn one photo of a customer's cards into a list the seller confirms, assigns owners to and prices.

**Architecture:** The browser finds each card in the photo, computes an image fingerprint for it and asks a Server Action for the 3 nearest catalog fingerprints (pgvector). Confirmed rows are saved in one insert. Manual entry is unchanged.

**Tech Stack:** Next.js 16, React 19, Supabase (pgvector), `@huggingface/transformers`, `@techstark/opencv-js`, `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-31-group-photo-card-entry-design.md`

## Global Constraints

- Start from `origin/main`. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code.
- Manual entry (customer, card search, amount, owner buttons) keeps working exactly as today.
- No paid or hosted AI service. The photo is never stored.
- Nothing is saved until "Add N cards"; every row needs a card name, an owner and a price.
- Model and detection code load only when the scan dialog opens.
- Every tracker query is filtered by the signed-in seller's `owner_id`.

## Review Focus

- Sideways phone photo (EXIF rotation): cards come out upright.
- No cards found: the seller can add rows by hand, not hit a dead end.
- Two copies of the same card: two rows, two sales.
- Model fails to download: rows still allow search by name.
- "Add N cards" tapped twice: saved once.

---

### Task 1: Ready-to-save rule

**Files:** Create `lib/tracker/groupEntry.ts`; test `tests/unit/groupEntry.test.ts` (written).

**Produces:** `type DraftRow = { cardName: string; ownerTag: string | null; amount: string; catalogCardId?: string | null }`; `readyRows(rows: DraftRow[])` returns the rows with `amount: number`, or `null` if the list is empty or any row is incomplete.

- [ ] Run `npx tsx --test tests/unit/groupEntry.test.ts`; expect FAIL (module not found).
- [ ] Implement `readyRows`; run again; expect 3 passes.

### Task 2: Accuracy test (gate)

Needs about 10 real group photos and their correct card names.

**Files:** Throwaway script outside the repo.

- [ ] Fingerprint the sets that appear in the photos, plus a few others, with DINOv2-small and CLIP ViT-B/32.
- [ ] Crop the cards from each photo and record how often the right card is first and in the top 3.
- [ ] Report to the owner. Below 8 of 10 in the top 3: stop and agree the fallback (crops plus typed names; Tasks 1, 3, 6 and 7 only).

### Task 3: Save many sales at once

**Files:** Modify `app/tracker/salesActions.ts`.

**Produces:** `addSales(input: { liveId: string; customerName: string; forShipping: boolean; rows: { cardName: string; amount: number; ownerTag: string; catalogCardId?: string | null }[] }): Promise<{ customerId: string; newCustomer: boolean }>`

- [ ] Same checks as `addSale` (live owned, every owner active, `money`, customer find-or-create), 1 to 100 rows, one `insert` call so a failure saves nothing.
- [ ] `npm test` and `npm run build` pass.

### Task 4: Catalog fingerprints

**Files:** Create a `supabase/` migration and `scripts/fingerprint-catalog.mjs` (style of `scripts/import-pokemon-catalog.mjs`).

**Produces:** table `catalog_card_embeddings` and function `match_catalog_cards(p_franchise, p_embedding, p_count)`, service role only, as in spec section 1.

- [ ] The script is resumable and skips cards already done for the current model.
- [ ] The owner runs the migration and the script; check row counts against the catalog.

### Task 5: Find cards and match them

**Files:** Create `lib/scan/detectCards.ts`, `lib/scan/embed.ts`, `app/tracker/scanActions.ts`.

**Produces:** `detectCards(image: ImageBitmap): Promise<HTMLCanvasElement[]>` in reading order; `embed(card: HTMLCanvasElement): Promise<number[]>`; `matchCards(vectors: number[][]): Promise<{ card: CatalogCard; similarity: number }[][]>`, 3 per vector.

- [ ] Reuse the card detection and warp code from the removed scanner (commits `f787dcf`, `7dce307`), including the Turbopack build fix `b6d9ecd`.
- [ ] Unit test the reading-order sort.

### Task 6: Review dialog

**Files:** Create `components/tracker/GroupScanDialog.tsx`.

**Consumes:** `readyRows`, `addSales`, `detectCards`, `embed`, `matchCards`, `CatalogPicker`.

- [ ] One row per card as in spec section 5, plus remove and "add a card by hand".

### Task 7: Button on Enter Sales

**Files:** Modify `components/tracker/EntryView.tsx`.

- [ ] Add "Scan group photo" beside the rapid-entry form, enabled with a live and a customer name. Leave the manual form as it is.
- [ ] Check on a phone: scan and add, then add one card manually, then copy the invoice and confirm all cards are on it.
