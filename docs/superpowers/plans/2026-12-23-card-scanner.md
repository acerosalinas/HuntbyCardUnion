# Real-Time Smart Card Scanner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the existing "tap to open the phone's native camera" scan buttons in Inventory and Bulk Upload with a live, in-browser scanner that outlines a detected trading card, crops/perspective-corrects it on capture, and hands the result back into the existing upload pipeline.

**Architecture:** A handful of pure, unit-tested modules under `lib/cardScanner/` (corner geometry, a frame-to-frame stability tracker) back a lazily-loaded OpenCV.js detection/warp pipeline, all driven by one new client component, `CardScannerModal`. That modal is swapped in for both existing "Scan" buttons; its `onCapture(file)` output flows through a new shared single-file upload helper into the exact same `normalizeImageFile → checkImageTypeClientSide → uploadCardImages` pipeline every other image already uses.

**Tech Stack:** Next.js/React client components, `@techstark/opencv-js` (WASM, lazy-loaded), existing `lib/imageNormalize.ts` / `lib/imageAccept.ts` / `app/admin/cardActions.ts` pipeline, `node:test` for pure-logic unit tests.

**Spec:** `docs/superpowers/specs/2026-12-23-card-scanner-design.md`

## Global Constraints

- Target card aspect ratio: 2.5:3.5 (≈0.7142857), the standard trading-card ratio.
- Detection runs on a downscaled offscreen canvas, longest side ~480px.
- "Ready to capture" requires the last ~8 frames' corners to agree within a small pixel tolerance.
- Canonical warped output size: ~1000×1400px (same 2.5:3.5 ratio).
- Enhancement is LAB-space CLAHE on the L channel only — never touches color channels.
- New dependency `@techstark/opencv-js` is dynamically imported only when the scanner modal opens; it must never load on a page that doesn't open it.
- Every scanner output (or fallback native-camera photo) must pass through the same `normalizeImageFile` → `checkImageTypeClientSide` → `uploadCardImages` pipeline already used by every other image upload — no parallel upload path.
- Camera permission denial, no camera, or OpenCV.js failing to load must fall back to the existing native `capture="environment"` file input, never a dead end.
- Capture tapped with no card currently detected is a no-op with a "hold the card steady" hint — it never warps a stale/empty frame.
- In Bulk Upload, each confirmed scan creates its own draft listing immediately (not batched at the end), so closing the scanner mid-sequence keeps every card already confirmed.
- No OCR, no barcode/QR, no catalog auto-fill, no multi-card-per-image capture.

## Review Focus

- A card held at an angle (not axis-aligned) must still score as a valid card quad — rejecting it would make the scanner useless for anything but a perfectly square-on shot.
- A quad that isn't card-shaped (near-square, or a long thin rectangle like a table edge or phone) must score low enough to be ignored, so the scanner doesn't highlight random background edges.
- One bad/blurred frame (a hand passing through) during an otherwise steady hold must not instantly flip the outline to "ready", and must not permanently break stability once good frames resume.
- Tapping Capture while nothing is currently detected must not produce a warped image from stale corners.
- Denied/unavailable camera must not strand the admin — the fallback native-capture input must still produce an image through the same `onCapture` path.

---

### Task 1: Corner geometry math

**Files:**
- Create: `lib/cardScanner/cornerGeometry.ts`
- Test: `tests/unit/cardScannerGeometry.test.ts`

**Interfaces:**
- Produces: `type Point = { x: number; y: number }`; `type Corners = [Point, Point, Point, Point]` (always ordered TL, TR, BR, BL); `CARD_ASPECT_RATIO: number` (2.5/3.5); `CARD_ASPECT_SCORE_THRESHOLD: number` (0.85); `sortCorners(points: Point[]): Corners`; `quadAspectScore(corners: Corners): number` (1 = exact card ratio, 0 = as different as possible, scored off actual side lengths so rotation doesn't affect it); `scaleCorners(corners: Corners, from: { width: number; height: number }, to: { width: number; height: number }): Corners`.

- [ ] **Step 1: Write the failing tests**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { sortCorners, quadAspectScore, scaleCorners, CARD_ASPECT_SCORE_THRESHOLD } from "../../lib/cardScanner/cornerGeometry";

test("sortCorners orders four arbitrary points as TL, TR, BR, BL", () => {
  const shuffled = [{ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 140 }, { x: 0, y: 140 }];
  assert.deepEqual(sortCorners(shuffled), [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 140 }, { x: 0, y: 140 }]);
});

test("quadAspectScore gives a near-perfect score to an upright card-ratio rectangle", () => {
  const corners: [any, any, any, any] = [{ x: 0, y: 0 }, { x: 250, y: 0 }, { x: 250, y: 350 }, { x: 0, y: 350 }];
  assert.ok(quadAspectScore(corners) > 0.98);
});

test("quadAspectScore stays high for the same card rotated, since it uses side lengths not a bounding box", () => {
  // A 250x350 rectangle rotated ~20 degrees about the origin.
  const cos = Math.cos(Math.PI / 9), sin = Math.sin(Math.PI / 9);
  const rotate = (x: number, y: number) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
  const corners: [any, any, any, any] = [rotate(0, 0), rotate(250, 0), rotate(250, 350), rotate(0, 350)];
  assert.ok(quadAspectScore(corners) > CARD_ASPECT_SCORE_THRESHOLD);
});

test("quadAspectScore rejects a near-square quad", () => {
  const corners: [any, any, any, any] = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }];
  assert.ok(quadAspectScore(corners) < CARD_ASPECT_SCORE_THRESHOLD);
});

test("quadAspectScore rejects a long thin rectangle", () => {
  const corners: [any, any, any, any] = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 100 }, { x: 0, y: 100 }];
  assert.ok(quadAspectScore(corners) < CARD_ASPECT_SCORE_THRESHOLD);
});

test("scaleCorners scales points linearly between two canvas sizes", () => {
  const corners: [any, any, any, any] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 140 }, { x: 0, y: 140 }];
  const scaled = scaleCorners(corners, { width: 100, height: 140 }, { width: 200, height: 280 });
  assert.deepEqual(scaled, [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 280 }, { x: 0, y: 280 }]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx tsx --test tests/unit/cardScannerGeometry.test.ts`
Expected: FAIL with "Cannot find module" (file doesn't exist yet)

- [ ] **Step 3: Implement `lib/cardScanner/cornerGeometry.ts`**

`sortCorners`: classic sum/diff method — TL has the smallest `x+y`, BR the largest `x+y`, TR the smallest `y-x`, BL the largest `y-x`. `quadAspectScore`: compute the quad's width as the average length of its top and bottom edges, height as the average length of its left and right edges, `ratio = min(width,height)/max(width,height)`, then `score = 1 - min(1, |ratio - CARD_ASPECT_RATIO| / CARD_ASPECT_RATIO)`. `scaleCorners`: multiply each point's `x` by `to.width/from.width` and `y` by `to.height/from.height`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx tsx --test tests/unit/cardScannerGeometry.test.ts`
Expected: PASS (all 6 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/cardScanner/cornerGeometry.ts tests/unit/cardScannerGeometry.test.ts
git commit -m "Add card-scanner corner geometry helpers"
```

---

### Task 2: Frame-to-frame stability tracker

**Files:**
- Create: `lib/cardScanner/stabilizer.ts`
- Test: `tests/unit/cardScannerStabilizer.test.ts`

**Interfaces:**
- Consumes: `Point`, `Corners` from Task 1 (`lib/cardScanner/cornerGeometry.ts`).
- Produces: `STABILIZER_HISTORY_SIZE: number` (8); `STABILIZER_PIXEL_TOLERANCE: number` (10); `class CornerStabilizer { push(corners: Corners | null): void; isStable(): boolean; current(): Corners | null }`.

- [ ] **Step 1: Write the failing tests**

```typescript
import { test } from "node:test";
import assert from "node:assert/strict";
import { CornerStabilizer, STABILIZER_HISTORY_SIZE } from "../../lib/cardScanner/stabilizer";

const card = (): [any, any, any, any] => [{ x: 10, y: 10 }, { x: 260, y: 10 }, { x: 260, y: 360 }, { x: 10, y: 360 }];

test("isStable is false before the history window fills up", () => {
  const s = new CornerStabilizer();
  for (let i = 0; i < STABILIZER_HISTORY_SIZE - 1; i++) s.push(card());
  assert.equal(s.isStable(), false);
});

test("isStable is true once the window fills with near-identical corners", () => {
  const s = new CornerStabilizer();
  for (let i = 0; i < STABILIZER_HISTORY_SIZE; i++) s.push(card());
  assert.equal(s.isStable(), true);
});

test("current() returns the most recently pushed corners while stable", () => {
  const s = new CornerStabilizer();
  for (let i = 0; i < STABILIZER_HISTORY_SIZE; i++) s.push(card());
  assert.deepEqual(s.current(), card());
});

test("a single null push breaks stability immediately, and current() returns null", () => {
  const s = new CornerStabilizer();
  for (let i = 0; i < STABILIZER_HISTORY_SIZE; i++) s.push(card());
  s.push(null);
  assert.equal(s.isStable(), false);
  assert.equal(s.current(), null);
});

test("stability resumes once the window refills with good frames after a null push", () => {
  const s = new CornerStabilizer();
  for (let i = 0; i < STABILIZER_HISTORY_SIZE; i++) s.push(card());
  s.push(null);
  for (let i = 0; i < STABILIZER_HISTORY_SIZE; i++) s.push(card());
  assert.equal(s.isStable(), true);
});

test("isStable is false when corners drift beyond the pixel tolerance across the window", () => {
  const s = new CornerStabilizer();
  for (let i = 0; i < STABILIZER_HISTORY_SIZE; i++) {
    const drift = i * 5; // drifts well past STABILIZER_PIXEL_TOLERANCE across the window
    s.push([{ x: 10 + drift, y: 10 }, { x: 260 + drift, y: 10 }, { x: 260 + drift, y: 360 }, { x: 10 + drift, y: 360 }]);
  }
  assert.equal(s.isStable(), false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx tsx --test tests/unit/cardScannerStabilizer.test.ts`
Expected: FAIL with "Cannot find module"

- [ ] **Step 3: Implement `lib/cardScanner/stabilizer.ts`**

Keep an internal array capped at `STABILIZER_HISTORY_SIZE` (push, then drop the oldest beyond the cap). `isStable()`: the window must be full and every entry non-null, and for each of the 4 corner indices the max pairwise distance between that corner's positions across the window must be `<= STABILIZER_PIXEL_TOLERANCE`. `current()`: the most recently pushed value (null or a `Corners`), independent of `isStable()`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx tsx --test tests/unit/cardScannerStabilizer.test.ts`
Expected: PASS (all 6 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/cardScanner/stabilizer.ts tests/unit/cardScannerStabilizer.test.ts
git commit -m "Add card-scanner frame stability tracker"
```

---

### Task 3: Lazy OpenCV.js loader

**Files:**
- Create: `lib/cardScanner/opencvLoader.ts`

**Interfaces:**
- Produces: `loadOpenCv(): Promise<OpenCv>` where `OpenCv` is whatever type `@techstark/opencv-js` exports (use its own types if it ships them; otherwise declare a minimal local type covering the functions Tasks 4-5 call).

- [ ] **Step 1: Install the dependency**

Run: `npm install @techstark/opencv-js`
Expected: added to `package.json` dependencies and `package-lock.json`.

- [ ] **Step 2: Implement `loadOpenCv()` in `lib/cardScanner/opencvLoader.ts`**

Module-scoped `let cached: Promise<OpenCv> | null = null;`. On first call, dynamically `import("@techstark/opencv-js")` and await the package's own readiness signal (check its README/type definitions for the installed version — commonly either an already-ready default export or an `onRuntimeInitialized` callback to await); cache that promise in `cached` so every later call returns the same resolved instance instead of reloading the WASM module. If loading fails, let the rejection propagate (the caller, Task 7, is what turns this into the fallback UI) and reset `cached` to `null` so a later retry can load again.

- [ ] **Step 3: Verify manually**

Run: `npm run dev`, open the admin Inventory "Add Listing" form in a browser, open devtools' Network tab, and confirm no `.wasm` file loads on page load. (The scanner UI that actually calls `loadOpenCv()` doesn't exist until Task 7 — for now, confirm via a temporary `console.log` + button in dev, or defer this check to Task 7's manual verification, noting it here as satisfied once Task 7 passes its network-tab check.)

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json lib/cardScanner/opencvLoader.ts
git commit -m "Add lazy OpenCV.js loader for the card scanner"
```

---

### Task 4: Card contour detection

**Files:**
- Create: `lib/cardScanner/detectCard.ts`

**Interfaces:**
- Consumes: `Corners`, `sortCorners`, `quadAspectScore`, `CARD_ASPECT_SCORE_THRESHOLD` (Task 1); `OpenCv` type (Task 3).
- Produces: `DETECTION_MAX_DIMENSION: number` (480); `MIN_CARD_AREA_RATIO: number` (0.15); `detectCardCorners(cv: OpenCv, source: HTMLCanvasElement): Corners | null` — `source` is already downscaled to `DETECTION_MAX_DIMENSION` on its longest side; returns the best candidate's corners in `source`'s own pixel coordinates, or `null` if nothing qualifies.

- [ ] **Step 1: Implement `detectCardCorners` in `lib/cardScanner/detectCard.ts`**

Pipeline: grayscale (`cv.cvtColor`, `COLOR_RGBA2GRAY`) → Gaussian blur (`cv.GaussianBlur`, 5×5 kernel) → edges (`cv.Canny`, thresholds 50/150) → `cv.findContours` (`RETR_LIST`, `CHAIN_APPROX_SIMPLE`) → for each contour, `cv.approxPolyDP` with epsilon `0.02 * cv.arcLength(contour, true)`; keep it as a candidate only if the simplified contour has exactly 4 points, is convex (`cv.isContourConvex`), its area is at least `MIN_CARD_AREA_RATIO` of the source canvas's area, and `quadAspectScore` on its (sorted) corners is at least `CARD_ASPECT_SCORE_THRESHOLD`. Among all candidates, return `sortCorners` of the one with the largest area; `null` if there are none. Release any OpenCV `Mat`/`MatVector` objects created along the way (`.delete()`) before returning, so repeated calls each frame don't leak WASM memory.

- [ ] **Step 2: Verify manually**

Build a small temporary harness page (or reuse Task 7 once it exists) that feeds a few real photos of trading cards — straight-on, rotated, and with background clutter — through `loadOpenCv()` + `detectCardCorners`, drawing the returned corners on a canvas. Confirm it finds the card's 4 corners in the straight-on and rotated cases, and returns `null` (not a false positive on the background) when no card is in frame. Remove the temporary harness once satisfied if it isn't Task 7 itself.

- [ ] **Step 3: Commit**

```bash
git add lib/cardScanner/detectCard.ts
git commit -m "Add card contour/corner detection pipeline"
```

---

### Task 5: Perspective warp and enhancement

**Files:**
- Create: `lib/cardScanner/warpCard.ts`

**Interfaces:**
- Consumes: `Corners`, `scaleCorners` (Task 1); `OpenCv` type (Task 3).
- Produces: `WARPED_CARD_WIDTH: number` (1000); `WARPED_CARD_HEIGHT: number` (1400); `warpAndEnhanceCard(cv: OpenCv, frame: HTMLCanvasElement, corners: Corners): HTMLCanvasElement` — `frame` is a full-resolution canvas (e.g. a video frame at its native size) and `corners` are already in `frame`'s own pixel coordinates; returns a new canvas sized `WARPED_CARD_WIDTH`×`WARPED_CARD_HEIGHT`.

- [ ] **Step 1: Implement `warpAndEnhanceCard` in `lib/cardScanner/warpCard.ts`**

Build the source/destination point matrices from `corners` (TL, TR, BR, BL) and the four corners of a `WARPED_CARD_WIDTH`×`WARPED_CARD_HEIGHT` rectangle, get the transform via `cv.getPerspectiveTransform`, and apply it with `cv.warpPerspective` into a `WARPED_CARD_WIDTH`×`WARPED_CARD_HEIGHT` `Mat`. Convert that `Mat` to LAB (`cv.cvtColor`, `COLOR_RGB2Lab`), split channels (`cv.split`), run `cv.CLAHE` (reasonable defaults, e.g. clip limit 2.0, 8×8 tile grid) on the L channel only, merge the channels back (`cv.merge`), convert back to RGB, and render the result onto a new `HTMLCanvasElement` (`cv.imshow`). Delete every intermediate `Mat`/`MatVector` before returning.

- [ ] **Step 2: Verify manually**

Using the same harness as Task 4 (or Task 7 once built), capture a real card and confirm the output canvas shows an upright, cropped, perspective-corrected image containing only the card — no visible background — with its printed colors and text looking like the original, not washed out or recolored.

- [ ] **Step 3: Commit**

```bash
git add lib/cardScanner/warpCard.ts
git commit -m "Add card perspective warp and CLAHE enhancement"
```

---

### Task 6: Shared single-file upload helper

**Files:**
- Create: `lib/uploadSingleCardImage.ts`

**Interfaces:**
- Consumes: `normalizeImageFile` (`lib/imageNormalize.ts`), `checkImageTypeClientSide` (`lib/imageAccept.ts`), `uploadCardImages` (`app/admin/cardActions.ts`).
- Produces: `uploadSingleCardImage(file: File): Promise<{ url: string; error: null } | { url: null; error: string }>`.

- [ ] **Step 1: Implement `uploadSingleCardImage` in `lib/uploadSingleCardImage.ts`**

`const normalized = await normalizeImageFile(file);` then run `checkImageTypeClientSide(normalized)` — if it returns a message, return `{ url: null, error: message }`. Otherwise build a `FormData` with `formData.append("files", normalized)`, call `uploadCardImages(formData)`, and return `{ url: urls[0], error: null }`. This mirrors the per-file logic already inline in `InventoryForm.tsx`'s `handleFilesSelected` and `BulkUploadDropzone.tsx`'s `handleFiles`, extracted so the scanner (Tasks 8-9) can reuse it without duplicating it.

- [ ] **Step 2: Verify manually**

This will be exercised end-to-end once Tasks 8-9 wire a real scanned file through it — no isolated check needed here beyond a type-check (`npx tsc --noEmit`) confirming it compiles against the existing functions' real signatures.

- [ ] **Step 3: Commit**

```bash
git add lib/uploadSingleCardImage.ts
git commit -m "Add shared single-file upload helper for the card scanner"
```

---

### Task 7: CardScannerModal component

**Files:**
- Create: `components/admin/CardScannerModal.tsx`

**Interfaces:**
- Consumes: `loadOpenCv` (Task 3); `detectCardCorners`, `DETECTION_MAX_DIMENSION` (Task 4); `CornerStabilizer` (Task 2); `warpAndEnhanceCard` (Task 5); `scaleCorners` (Task 1).
- Produces: `interface CardScannerModalProps { open: boolean; onClose: () => void; onCapture: (file: File) => void }`; `export function CardScannerModal(props: CardScannerModalProps)`.

- [ ] **Step 1: Implement `CardScannerModal` in `components/admin/CardScannerModal.tsx`**

A `"use client"` component rendering `null` when `!open`. Internal state machine: `"initializing"` → on mount, `Promise.all([loadOpenCv(), navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } })])`; on success go to `"live"` with the stream attached to a `<video muted playsInline autoPlay>`; on failure (camera denied/unavailable, or OpenCV failed to load) go to `"fallback"`.

`"live"`: a `requestAnimationFrame` loop draws the current video frame onto an offscreen canvas downscaled to `DETECTION_MAX_DIMENSION`, calls `detectCardCorners`, pushes the result into a `CornerStabilizer` kept in a ref, and draws an outline on a visible overlay `<canvas>` (corners scaled up via `scaleCorners` to the video's displayed size) — one style when `stabilizer.isStable()`, another otherwise, and on-screen guidance text ("Position a single card in the frame") when `stabilizer.current()` is `null`. A visible Capture button: if `stabilizer.current()` is `null`, show a brief "Hold the card steady" hint and do nothing further; otherwise grab a full-resolution frame from the `<video>` onto a canvas sized to `video.videoWidth`/`videoHeight`, scale the stabilizer's current corners up to that size, call `warpAndEnhanceCard`, and move to `"reviewing"` with that result canvas. A visible Close (X) button stops every track on the stream and calls `onClose()`.

`"reviewing"`: show the result canvas full-screen with Retake (discard it, return to `"live"` — the stream keeps running, no new permission prompt) and Confirm (`canvas.toBlob` → wrap as a `File` named `scan-${Date.now()}.jpg` → call `onCapture(file)` → return to `"live"` so the admin can scan the next card).

`"fallback"`: an explanatory message plus a visible "Take Photo" button that opens a hidden `<input type="file" accept="image/*" capture="environment">`; its `onChange` calls `onCapture(file)` directly with the raw picked file (no detection/warp possible here) and clears the input's value so it can be used again; a Done button calls `onClose()`.

On unmount, or whenever leaving `"live"`/`"fallback"` via `onClose`, stop every `MediaStreamTrack` on the active stream and cancel the `requestAnimationFrame` loop.

- [ ] **Step 2: Verify manually — happy path**

`npm run dev`, open the component wherever Task 8 wires it in (or temporarily render it from a throwaway page). On a device with a camera: confirm the live outline tracks a real card as it moves and rotates, turns to its "ready" style once held steady, Capture shows a cropped/upright/color-accurate preview, Retake returns to live detection without a new permission prompt, and Confirm returns to live detection ready for another scan.

- [ ] **Step 3: Verify manually — fallback and edge cases**

Deny the camera permission prompt (or test on a device/browser with no camera) and confirm the modal falls back to the native capture input, and a photo taken that way still reaches `onCapture`. Tap Capture while no card is in frame and confirm it no-ops with the hint instead of producing a warped image. Close the modal (X or Done) and confirm the camera indicator light turns off (all tracks `readyState === "ended"`). Open devtools' Network tab and confirm the OpenCV.js `.wasm` file loads only once the modal opens, not on initial page load.

- [ ] **Step 4: Commit**

```bash
git add components/admin/CardScannerModal.tsx
git commit -m "Add CardScannerModal: live detection, capture, review, fallback"
```

---

### Task 8: Wire the scanner into the Inventory form

**Files:**
- Modify: `components/admin/InventoryForm.tsx`

**Interfaces:**
- Consumes: `CardScannerModal` (Task 7); `uploadSingleCardImage` (Task 6).

- [ ] **Step 1: Replace the native camera input with the scanner**

Remove `cameraInputRef` and its hidden `<input type="file" accept="image/*" capture="environment">`. Add `const [scannerOpen, setScannerOpen] = useState(false);`. Change the existing "Scan" button's `onClick` from `cameraInputRef.current?.click()` to `setScannerOpen(true)`. Render `<CardScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onCapture={handleScanCapture} />` alongside the existing `fileInputRef` input.

- [ ] **Step 2: Implement `handleScanCapture`**

```typescript
const handleScanCapture = async (file: File) => {
  setError(null);
  setUploading(true);
  try {
    const result = await uploadSingleCardImage(file);
    if (result.error) setError(result.error);
    else setImages((prev) => [...prev, result.url]);
  } finally {
    setUploading(false);
  }
};
```

- [ ] **Step 3: Verify manually**

`npm run dev`, open Inventory → Add Listing, tap Scan, complete a scan, Confirm. Confirm the new photo appears as a thumbnail in Card Images exactly like one added via "Add", and that submitting the listing saves it.

- [ ] **Step 4: Commit**

```bash
git add components/admin/InventoryForm.tsx
git commit -m "Use the live card scanner in the Inventory form"
```

---

### Task 9: Wire the scanner into Bulk Upload, with per-scan drafts

**Files:**
- Modify: `components/admin/BulkUploadDropzone.tsx`
- Modify: `components/admin/BulkUploadWorkspace.tsx`
- Modify: `components/admin/RapidFillQueue.tsx`

**Interfaces:**
- Consumes: `CardScannerModal` (Task 7); `uploadSingleCardImage` (Task 6); `createDraftCards` (existing, `app/admin/cardActions.ts`).

- [ ] **Step 1: Let `RapidFillQueue` absorb newly-appended drafts**

`RapidFillQueue`'s `queue` state is currently seeded once from its `initialDrafts` prop and never re-syncs. Add a `useEffect` keyed on `initialDrafts` that appends any entries whose `id` isn't already in `queue`, leaving existing entries (and any in-progress edits to them) untouched:

```typescript
useEffect(() => {
  setQueue((prev) => {
    const existingIds = new Set(prev.map((c) => c.id));
    const fresh = initialDrafts.filter((c) => !existingIds.has(c.id));
    return fresh.length > 0 ? [...prev, ...fresh] : prev;
  });
}, [initialDrafts]);
```

- [ ] **Step 2: Have `BulkUploadDropzone` open the scanner via a prop instead of a native input**

Remove `cameraInputRef` and its hidden `<input type="file" accept="image/*" capture="environment">`. Add `onScan: () => void` to its props interface and destructuring. Change the "Scan with Camera" button's `onClick` from `cameraInputRef.current?.click()` to `onScan`.

- [ ] **Step 3: Hoist the scanner modal into `BulkUploadWorkspace`**

Add `const [scannerOpen, setScannerOpen] = useState(false);` and `const [scanError, setScanError] = useState<string | null>(null);`. Implement:

```typescript
const handleScanCapture = async (file: File) => {
  setScanError(null);
  const result = await uploadSingleCardImage(file);
  if (result.error) {
    setScanError(result.error);
    return;
  }
  const [draft] = await createDraftCards([result.url]);
  setDrafts((prev) => [...prev, draft]);
};
```

Render, outside the `drafts.length === 0 ? <BulkUploadDropzone ... /> : <RapidFillQueue ... />` branch so it survives that swap: `{scanError && <p className="text-sm text-sold">{scanError}</p>}` and `<CardScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onCapture={handleScanCapture} />`. Pass `onScan={() => setScannerOpen(true)}` to `<BulkUploadDropzone onCreated={setDrafts} onScan={() => setScannerOpen(true)} />`, and pass `initialDrafts={drafts}` (not `initialDrafts={initialDrafts}`) to `<RapidFillQueue>` so it keeps receiving the growing array.

- [ ] **Step 4: Verify manually**

`npm run dev`, open Bulk Upload, tap "Scan with Camera", scan and confirm one card — the page should switch to the Rapid Fill queue showing that single draft, with the scanner still open on top. Scan and confirm a second card without closing the scanner — the queue should now show both drafts, and any text already typed into the first draft's fields must still be there. Close the scanner (Done) and confirm both drafts remain in the queue.

- [ ] **Step 5: Commit**

```bash
git add components/admin/BulkUploadDropzone.tsx components/admin/BulkUploadWorkspace.tsx components/admin/RapidFillQueue.tsx
git commit -m "Use the live card scanner in Bulk Upload, with per-scan drafts"
```
