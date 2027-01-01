"use client";

/**
 * Reads collector numbers off a photo of cards, in the browser. The photo never leaves the device.
 * The OCR code (tesseract.js) is only downloaded when a photo is opened; its engine and English data come from jsDelivr.
 */

import type { Worker } from "tesseract.js";
import { Box, dedupeReads, OcrWord, parseLines, ReadCode, readingOrder, Rect, tileRects } from "./cardNumber";

// Tuned on a synthetic nine-card photo: smaller tiles and this upscale read the most numbers.
const TILE = 600;
const OVERLAP = 150;
const SCALE = 1.5;
/** Squares (size, upscale) tried around a tapped point until one reads a number. */
const TAP_TRIES = [
  [400, 2],
  [600, 2],
  [400, 1.5],
];
/** The original is read, not the shrunk upload copy. A 12 MP photo (4032px) stays as it is: even a slight resize blurs the numbers. */
const MAX_SIDE = 4096;
const LOAD_TIMEOUT_MS = 60_000;

export type CardRead = ReadCode & { crop: string };

export interface CardReader {
  /** The picture as the browser can show it (HEIC is converted). */
  preview: Blob;
  /** The size of the picture the numbers' boxes are measured on. */
  width: number;
  height: number;
  /** Reads the whole photo. Stopping returns what has been read so far; `failed` counts the parts that couldn't be read. */
  scan: (signal: AbortSignal, onProgress: (part: number, parts: number) => void) => Promise<{ reads: CardRead[]; failed: number }>;
  /** Reads again around a point, given as fractions of the picture's width and height. The number nearest the point, or null. */
  readAt: (x: number, y: number) => Promise<CardRead | null>;
  close: () => void;
}

async function decode(file: File): Promise<{ bitmap: ImageBitmap; preview: Blob }> {
  let preview: Blob = file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (err) {
    if (!/\.(heic|heif)$/i.test(file.name) && !/hei[cf]/.test(file.type)) throw err;
    const heic2any = (await import("heic2any")).default;
    const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 });
    preview = Array.isArray(converted) ? converted[0] : converted;
    bitmap = await createImageBitmap(preview);
  }
  const shrink = MAX_SIDE / Math.max(bitmap.width, bitmap.height);
  if (shrink >= 1) return { bitmap, preview };
  const small = await createImageBitmap(bitmap, { resizeWidth: Math.round(bitmap.width * shrink), resizeHeight: Math.round(bitmap.height * shrink), resizeQuality: "high" });
  bitmap.close();
  return { bitmap: small, preview };
}

/** Starts a worker within a time limit. One that arrives late, or can't be set up, is ended so it doesn't stay in memory. */
export async function startWithin<W extends { terminate: () => Promise<unknown> }>(
  create: (onError: (err: unknown) => void) => Promise<W>,
  setUp: (worker: W) => Promise<unknown>,
  timeoutMs: number,
): Promise<W> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let created: Promise<W> | undefined;
  try {
    const worker = await new Promise<W>((resolve, reject) => {
      // A blocked or dead CDN can leave createWorker pending for ever.
      timer = setTimeout(() => reject(new Error("The number reader took too long to download.")), timeoutMs);
      created = create(reject);
      created.then(resolve, reject);
    });
    await setUp(worker);
    return worker;
  } catch (err) {
    created?.then((w) => w.terminate()).catch(() => {});
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function startWorker(): Promise<Worker> {
  const { createWorker, PSM } = await import("tesseract.js");
  return startWithin<Worker>(
    (errorHandler) => createWorker("eng", 1, { errorHandler }),
    (worker) => worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-" }),
    LOAD_TIMEOUT_MS,
  );
}

/** Reads tile after tile. One that fails is counted and skipped; stopping takes effect at once. */
export async function scanTiles<A, R>(tiles: A[], read: (tile: A) => Promise<R[]>, signal: AbortSignal, onProgress: (part: number, parts: number) => void) {
  const reads: R[] = [];
  let failed = 0;
  const stopped = new Promise<null>((resolve) => signal.addEventListener("abort", () => resolve(null), { once: true }));
  for (let i = 0; i < tiles.length && !signal.aborted; i++) {
    onProgress(i + 1, tiles.length);
    try {
      const part = await Promise.race([read(tiles[i]), stopped]);
      if (part) reads.push(...part);
    } catch (err) {
      console.warn("Could not read part of the photo:", err);
      failed++;
    }
  }
  return { reads, failed };
}

function draw(bitmap: ImageBitmap, area: Rect, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't read the photo.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, area.left, area.top, area.width, area.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The part of the photo above and around a number, wide enough to tell which card it is on. */
function crop(bitmap: ImageBitmap, box: Box): string {
  const span = (box.x1 - box.x0) * 6;
  const left = Math.max(0, Math.min((box.x0 + box.x1 - span) / 2, bitmap.width - span));
  const top = Math.max(0, box.y1 + span * 0.08 - span);
  const area = { left, top, width: Math.min(span, bitmap.width - left), height: Math.min(span, bitmap.height - top) };
  return draw(bitmap, area, 240, (240 * area.height) / area.width).toDataURL("image/jpeg", 0.8);
}

export async function openCardPhoto(file: File, onePiece: boolean): Promise<CardReader> {
  const { bitmap, preview } = await decode(file);
  let worker: Promise<Worker> | null = null;
  let closed = false;
  let running: Promise<unknown> = Promise.resolve();

  const ready = () => {
    // A failed download can be tried again on the next read.
    worker ??= startWorker().catch((err) => {
      worker = null;
      throw err;
    });
    return worker;
  };

  const read = async (area: Rect, scale: number): Promise<ReadCode[]> => {
    const ocr = await ready();
    if (closed) return [];
    const job = ocr.recognize(draw(bitmap, area, area.width * scale, area.height * scale), {}, { blocks: true });
    running = job;
    const { data } = await job;
    const lines: OcrWord[][] = (data.blocks ?? [])
      .flatMap((b) => b.paragraphs)
      .flatMap((p) => p.lines)
      .map((l) =>
        l.words.map(({ text, confidence, bbox }) => ({
          text,
          confidence,
          x0: area.left + bbox.x0 / scale,
          y0: area.top + bbox.y0 / scale,
          x1: area.left + bbox.x1 / scale,
          y1: area.top + bbox.y1 / scale,
        })),
      );
    return parseLines(lines, onePiece);
  };

  const withCrop = (r: ReadCode): CardRead => ({ ...r, crop: crop(bitmap, r) });

  return {
    preview,
    width: bitmap.width,
    height: bitmap.height,
    scan: async (signal, onProgress) => {
      // A reader that can't start fails here, once, rather than on every tile. Stop works during the download too.
      // A signal that has already fired doesn't fire again, so that is checked first.
      if (!signal.aborted) await Promise.race([ready(), new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))]);
      const tiles = tileRects(bitmap.width, bitmap.height, TILE, OVERLAP);
      const { reads, failed } = await scanTiles(tiles, (tile) => read(tile, SCALE), signal, onProgress);
      return { reads: closed ? [] : readingOrder(dedupeReads(reads)).map(withCrop), failed };
    },
    readAt: async (x, y) => {
      const px = x * bitmap.width;
      const py = y * bitmap.height;
      for (const [size, scale] of TAP_TRIES) {
        const width = Math.min(size, bitmap.width);
        const height = Math.min(size, bitmap.height);
        const area = { left: Math.max(0, Math.min(px - width / 2, bitmap.width - width)), top: Math.max(0, Math.min(py - height / 2, bitmap.height - height)), width, height };
        const reads = dedupeReads(await read(area, scale));
        const away = (r: Box) => Math.hypot((r.x0 + r.x1) / 2 - px, (r.y0 + r.y1) / 2 - py);
        if (reads.length > 0) return withCrop(reads.sort((a, b) => away(a) - away(b))[0]);
        if (closed) break;
      }
      return null;
    },
    close: () => {
      closed = true;
      // Let the tile being read finish first: tesseract.js throws if its worker is taken away part-way through a read.
      const end = () => worker?.then((w) => w.terminate()).catch(() => {});
      running.then(end, end);
      bitmap.close();
    },
  };
}
