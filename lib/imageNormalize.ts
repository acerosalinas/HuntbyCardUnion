"use client";

import { checkImageTypeClientSide } from "@/lib/imageAccept";

// Tightened from 2000px/3MB/1.5MB after the project's Supabase Cached
// Egress quota (5GB/month) got blown out to 17GB+ - every view of every
// listing photo counts against it, so the actual fix is smaller files, not
// fewer of them. 1400px is still plenty to judge a card's condition/
// centering at typical zoom; a trading card doesn't need 2000px of detail
// to look authentic.
const MAX_DIMENSION = 1400; // longest side, px
const JPEG_QUALITY_START = 0.82;
const JPEG_QUALITY_MIN = 0.4;
// Headroom under ACCEPTED cap (lib/imageAccept.ts's MAX_IMAGE_BYTES) so the
// iterative quality-reduction loop below reliably lands under that check
// instead of right on the edge of it.
const OUTPUT_TARGET_BYTES = 1.5 * 1024 * 1024;
// Already-small accepted-format files skip re-encoding entirely - no
// reason to degrade a photo that was never going to be the problem. Lower
// than OUTPUT_TARGET_BYTES so a file just under the old passthrough limit
// doesn't skip the pipeline entirely and land bigger than a fresh upload
// would.
const PASSTHROUGH_MAX_BYTES = 600 * 1024;
// heic2any (WASM, sometimes worker-based) and createImageBitmap can both
// hang indefinitely - never reject, just never resolve - on a handful of
// real-world HEIC files (Live Photos, burst-mode containers). Without this,
// one bad file in a 30-photo batch stalls normalizeImageFiles() forever with
// no error, since try/catch can't save you from a promise that never
// settles - exactly the "no error, just waits forever" bulk-upload report
// this was added for.
const NORMALIZE_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

function isHeicFile(file: File): boolean {
  return /\.(heic|heif)$/i.test(file.name) || file.type === "image/heic" || file.type === "image/heif";
}

function isAlreadyAcceptedFormat(file: File): boolean {
  return file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp" || file.type === "image/gif";
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * Normalizes any browser-selected/captured photo into a JPEG File
 * comfortably under Vercel's 4.5MB serverless function request body limit -
 * a full-resolution phone camera photo is routinely 5-15MB, well past that
 * platform ceiling regardless of format, which is what actually causes the
 * opaque "unexpected error" on upload (the app's own MAX_IMAGE_BYTES cap in
 * lib/imageAccept.ts used to allow up to 20MB, far beyond what the request
 * could ever actually deliver). HEIC/HEIF - which no browser but Safari can
 * decode - gets converted via heic2any first; everything else (already-small
 * accepted formats aside) gets downscaled/recompressed via canvas.
 *
 * Falls back to returning the original file untouched if normalization
 * fails for any reason (e.g. an unsupported/corrupt file, or a very old
 * browser missing createImageBitmap) - checkImageTypeClientSide/
 * validateImageFile downstream are still the source of truth and will
 * reject it with their own readable message rather than this silently
 * uploading something broken.
 */
export async function normalizeImageFile(file: File): Promise<File> {
  if (!isHeicFile(file) && isAlreadyAcceptedFormat(file) && file.size <= PASSTHROUGH_MAX_BYTES) {
    return file;
  }

  try {
    let workingBlob: Blob = file;

    if (isHeicFile(file)) {
      const heic2any = (await import("heic2any")).default;
      const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: JPEG_QUALITY_START });
      workingBlob = Array.isArray(converted) ? converted[0] : converted;
    }

    const bitmap = await createImageBitmap(workingBlob);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // White background first - JPEG has no alpha channel, so a transparent
    // PNG would otherwise composite onto black in most browsers.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    let quality = JPEG_QUALITY_START;
    let outputBlob = await canvasToBlob(canvas, quality);
    while (outputBlob && outputBlob.size > OUTPUT_TARGET_BYTES && quality > JPEG_QUALITY_MIN) {
      quality -= 0.15;
      outputBlob = await canvasToBlob(canvas, quality);
    }
    if (!outputBlob) return file;

    const newName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([outputBlob], newName, { type: "image/jpeg" });
  } catch (err) {
    console.warn(`Could not normalize "${file.name}" - uploading the original file instead:`, err);
    return file;
  }
}

/**
 * Sequential (not parallel) so a 30-photo bulk upload doesn't decode 30
 * bitmaps into memory at once. Each file is capped at NORMALIZE_TIMEOUT_MS -
 * falls back to the original, untouched file rather than let one stuck file
 * hang the rest of the batch (see the comment on that constant above).
 * `onProgress`, if given, is called before each file starts (1-indexed) so
 * the UI can show real per-file progress instead of one static message for
 * however long the whole batch takes.
 */
export async function normalizeImageFiles(files: File[], onProgress?: (index: number, total: number) => void): Promise<File[]> {
  const out: File[] = [];
  for (let i = 0; i < files.length; i++) {
    onProgress?.(i + 1, files.length);
    out.push(await withTimeout(normalizeImageFile(files[i]), NORMALIZE_TIMEOUT_MS, files[i]));
  }
  return out;
}

/**
 * For payment screenshots: shrinks/converts the picked file (phone screenshots can be several MB, and iPhones may hand over HEIC)
 * and checks it, so what reaches the server is always small and a readable problem is shown here instead of a failed upload.
 */
export async function preparePaymentProof(file: File): Promise<{ file: File; error: null } | { file: null; error: string }> {
  const prepared = await normalizeImageFile(file);
  const problem = checkImageTypeClientSide(prepared);
  return problem ? { file: null, error: problem } : { file: prepared, error: null };
}
