# Real-Time Smart Card Scanner — Design

## Intent / Why

Admins currently "scan" a card by tapping a button that just opens the phone's native camera app (`capture="environment"` file input) and hands back one raw, uncropped photo. That photo still includes background, is often skewed, and gets no automatic cropping — the admin has to live with whatever the phone camera gave them. This feature replaces that shortcut with a real in-browser scanner that finds the card's edges live, lets the admin confirm it's framed correctly, and hands back a cropped, perspective-corrected, lightly cleaned-up image — one card per scan.

## Goals

- Live camera preview with a continuously updated outline around a single detected trading card.
- Outline changes appearance when the card is reliably framed and ready to capture.
- Capture produces an image containing only the card: cropped, perspective-corrected (four-corner warp), minor cleanup — not the surrounding background.
- Retake/Confirm step before the image is handed back.
- Works for Pokémon, One Piece, and other trading cards (standard ~2.5:3.5 aspect ratio), on both mobile and desktop cameras.
- Drops into the two places that already have a "Scan" button — [InventoryForm.tsx](../../../components/admin/InventoryForm.tsx) and [BulkUploadDropzone.tsx](../../../components/admin/BulkUploadDropzone.tsx) — without changing how either form stores, normalizes, or uploads images today.

## Non-Goals

- No barcode/QR scanning, no OCR, no catalog/card identification or auto-fill from the scan.
- No multi-card-per-image capture or batch segmentation — one card per scan, as today's "one photo per tap" flow already assumes.
- No change to how images are stored, normalized (`lib/imageNormalize.ts`), or uploaded (`uploadCardImages` in `app/admin/cardActions.ts`) once a scan produces its final image — the scanner is a new way to *produce* a File; everything downstream is unchanged.

## Anti-Goals

- Must not crop so tightly that real artwork, text, or border gets cut off.
- Must not run aggressive AI background/noise removal that smooths over card texture or alters the printed colors — only mild, local contrast cleanup.
- Must not strand an admin whose browser/device has no camera or who denies camera permission — graceful fallback to the existing native-camera-capture input is required, not a dead end.
- Must not meaningfully slow down the main app's page-load for pages that never open the scanner.

## Constraints

- Next.js/React (client components only — camera access is browser-only), no existing computer-vision dependency in the project.
- Images already flow through `normalizeImageFile` → `checkImageTypeClientSide` → `uploadCardImages` (per-file Server Action calls, Vercel's 4.5MB body limit). The scanner must hand its output into that same pipeline, not a parallel one.
- Must perform acceptably on mid-range mobile phones — detection runs every frame, so it has to stay cheap.
- Supabase Cached Egress is already a tracked cost concern (see comments in `lib/imageNormalize.ts`); the scanner's output must still end up normalized to the same ~1400px/1.5MB ceiling before upload, not bypass it.

## Approaches Considered

**A. OpenCV.js (WASM) via npm, lazy-loaded, as one shared modal component — chosen.**
Use `@techstark/opencv-js` (an npm-packaged OpenCV.js build, not a CDN `<script>` tag) for grayscale/blur/Canny edge detection, contour finding, `approxPolyDP` quad detection, and `warpPerspective` for the four-corner crop. The WASM module (~8MB) is dynamically imported only when the scanner modal actually opens, so it never touches the main bundle or initial page load. One `CardScannerModal` component is built and swapped in for both existing "Scan" buttons.
*Trade-off:* mature, well-tested primitives for exactly this problem (contour/corner finding, homography warp) at the cost of a sizeable WASM payload — mitigated by lazy-loading it only on demand.

**B. Hand-rolled Canvas/JS edge detection, no external library.**
Implement Sobel edge detection and a custom quadrilateral finder, plus hand-rolled homography math for the perspective warp.
*Rejected:* this re-implements a meaningful slice of OpenCV with none of its robustness against real-world lighting, reflections on sleeved cards, or busy backgrounds, and still needs a from-scratch perspective-transform solver. The spec specifically calls for accurate boundary detection and a proper CV library — this approach trades a large engineering/risk cost for a worse result.

**C. Third-party hosted card-scanning SDK/SaaS.**
*Rejected:* would send camera frames to an external service for a self-hosted app that has no other external image-processing dependency, raising both cost and privacy questions, and conflicts with "integrate into the existing system without unnecessarily changing... workflows."

## How It Works (decided)

**Camera & detection loop**
- `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } })`; desktop without a rear camera just gets whatever default camera the browser picks.
- Each frame: draw the current video frame to a small offscreen canvas (longest side ~480px, for speed), grayscale → Gaussian blur → Canny → `findContours` → `approxPolyDP` to reduce to quadrilaterals → keep the single largest contour whose area ratio and aspect ratio (allowing for rotation) are consistent with a ~2.5:3.5 trading card. Scale its corner points back up to the preview canvas's coordinate space to draw the outline.
- Track the last ~8 frames of corner points. When they've stayed within a small pixel tolerance (card is held steady and well-framed), the outline switches color/style to "ready"; otherwise it stays in its default "searching" style. The capture button is always available — the ready state is a visual aid, not a hard gate.
- If no card-like quadrilateral is found, show on-screen guidance ("Position a single card in the frame") instead of a stale/empty outline.

**Capture & processing**
- On capture, grab a full-resolution frame from the live video element (not the downscaled detection canvas), scale the last stable corner points up to that resolution, sort them (TL/TR/BR/BL), and run `cv.warpPerspective` into a canonical ~1000×1400px output matching the card's aspect ratio.
- Light enhancement only: convert to LAB color space and apply CLAHE (contrast-limited adaptive histogram equalization) to the L channel only, then convert back — sharpens perceived detail/centering without shifting the card's actual printed colors.
- Show the warped+enhanced result full-screen with **Retake** (discard, return to the live detection view, camera stream stays open) and **Confirm** (convert canvas to a JPEG `File`, hand it to the same per-file pipeline every other image upload already uses — `normalizeImageFile` → `checkImageTypeClientSide` → `uploadCardImages`).
- After Confirm, the modal returns to the live detection view so the admin can immediately scan the next card; a separate **Done** control closes it. Each confirmed scan is uploaded/appended independently, so closing mid-sequence keeps whatever was already confirmed.
- **Capture with nothing detected:** if the Capture button is tapped while no card-like quadrilateral is currently found at all, it no-ops and shows a brief "hold the card steady" hint rather than warping a stale or empty frame.

**Fallback & error handling**
- Camera permission denied, no camera available, or `getUserMedia` unsupported: show an inline message and fall back to the existing native `capture="environment"` file input (today's behavior) rather than leaving the admin stuck.
- OpenCV.js failing to load (e.g. network issue) gets the same fallback.

**Integration**
- One new shared component, e.g. `components/admin/CardScannerModal.tsx`, taking an `onCapture(file: File)` callback.
- Both `InventoryForm.tsx`'s "Scan" button and `BulkUploadDropzone.tsx`'s "Scan with Camera" button open this modal instead of the native capture input. A small shared helper (extracted from each component's existing `handleFilesSelected`/`handleFiles`) runs a single `File` through normalize → type-check → upload, so the scanner's output and a picked file follow identical code, and no existing upload/storage/DB logic changes.
- New dependency: `@techstark/opencv-js`.
- **Bulk Upload draft timing (changes existing behavior):** today, [BulkUploadDropzone.tsx](../../../components/admin/BulkUploadDropzone.tsx)'s `handleFiles` uploads every picked/captured photo first and makes one `createDraftCards` call at the end, creating all draft listings together. For the scanner, each confirmed scan instead uploads and calls `createDraftCards` for that single image immediately, firing `onCreated` per scan rather than once for the whole batch — so a draft listing exists for every card already confirmed even if the admin closes the modal before scanning more. Regular (non-scanner) multi-file picks/drops keep today's one-batch-call behavior unchanged; this per-image draft creation applies only to the scanner's confirm step.
- **WASM loading:** no project today bundles a WASM dependency. If `@techstark/opencv-js`'s dynamic import needs a Next.js/webpack config change (e.g. enabling async WebAssembly) to load cleanly, that's an implementation detail to resolve during the build, not a change to this design.

## Left to the Builder

- Exact tuning constants: minimum contour area ratio, aspect-ratio tolerance (for rotation), stability frame count and pixel tolerance for the "ready" outline, CLAHE clip limit/tile size.
- Exact visual styling of the modal, outline, and instructional text, matching the existing navy/gold/ivory design system used elsewhere in the admin UI.
- Exact wording of on-screen guidance and error messages.
- Whether/how to show a lightweight loading state while OpenCV.js's WASM module initializes on first open.
