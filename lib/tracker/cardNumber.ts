/**
 * Turning the words read off a photo of cards into printed collector numbers (pure - no imports).
 * Pokemon: "025/165", "TG05/TG30". One Piece: "OP01-025", "P-001".
 */

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export type OcrWord = Box & { text: string; confidence: number };
export type ReadCode = Box & { code: string; confidence: number };

/** What the server accepts as a code; the parser only ever produces these. */
export const CARD_CODE = /^(?:(TG|GG|SV|RC)?\d{1,3}\/\1\d{2,3}|(?:OP|ST|EB|PRB)\d{2}-\d{3}|P-\d{3})$/;

// A digit, or a letter the OCR commonly reads in its place.
const D = "[0-9OoIl|SB]";
const DIGITS: Record<string, string> = { O: "0", o: "0", I: "1", l: "1", "|": "1", S: "5", B: "8" };
const toDigits = (s: string) => s.replace(/[OoIl|SB]/g, (c) => DIGITS[c]);
const hasDigit = (s: string) => /\d/.test(s);

// Not straight after a digit, a lookalike or a dash: that is the middle of a longer number with a misread start.
const POKEMON = new RegExp(`(?<![0-9OoIl|SBT-])(TG|GG|SV|RC)?(${D}{1,3}) ?/ ?(TG|GG|SV|RC)?(${D}{2,3})(?![0-9])`, "g");
const ONE_PIECE = new RegExp(`(?<![0-9])(?:(PRB|[O0]P|ST|EB)(${D}{2}) ?- ?|(?<![A-Za-z])(P) ?- ?)(${D}{3})(?![0-9])`, "g");

function pokemonCode(m: RegExpMatchArray): string | null {
  const [, prefix = "", number, totalPrefix = "", total] = m;
  // Both sides carry the same letters, and at least one real digit each - otherwise it is just a word with a slash.
  if (prefix !== totalPrefix || !hasDigit(number) || !hasDigit(total)) return null;
  const [n, t] = [toDigits(number), toDigits(total)];
  // Cards that pad with zeros pad to the width of the total ("098/182"), so "098/18" has lost a digit.
  if (!prefix && n.startsWith("0") && n.length !== t.length) return null;
  return `${prefix}${n}/${prefix}${t}`;
}

function onePieceCode(m: RegExpMatchArray): string | null {
  const [, prefix, set, promo, number] = m;
  if (!hasDigit(number) || (set !== undefined && !hasDigit(set))) return null;
  return promo ? `P-${toDigits(number)}` : `${prefix.replace("0", "O")}${toDigits(set)}-${toDigits(number)}`;
}

/** Codes found in lines of OCR words, each with the box of the words it came from. */
export function parseLines(lines: OcrWord[][], onePiece: boolean): ReadCode[] {
  const out: ReadCode[] = [];
  for (const words of lines) {
    let text = "";
    const spans = words.map((w) => {
      const start = text ? text.length + 1 : 0;
      text = text ? `${text} ${w.text}` : w.text;
      return { w, start, end: start + w.text.length };
    });
    for (const m of text.matchAll(onePiece ? ONE_PIECE : POKEMON)) {
      const code = onePiece ? onePieceCode(m) : pokemonCode(m);
      if (!code) continue;
      const used = spans.filter((s) => s.start < m.index + m[0].length && s.end > m.index).map((s) => s.w);
      out.push({
        code,
        x0: Math.min(...used.map((w) => w.x0)),
        y0: Math.min(...used.map((w) => w.y0)),
        x1: Math.max(...used.map((w) => w.x1)),
        y1: Math.max(...used.map((w) => w.y1)),
        confidence: Math.min(...used.map((w) => w.confidence)),
      });
    }
  }
  return out;
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const distance = (a: Box, b: Box) => Math.hypot(a.x0 + a.x1 - b.x0 - b.x1, a.y0 + a.y1 - b.y0 - b.y1) / 2;

/** Whether two reads are the same printed number: the same spot, or the same code within its own length of it. Further apart is a second copy. */
export function sameSpot(a: ReadCode, b: ReadCode): boolean {
  return overlaps(a, b) || (a.code === b.code && distance(a, b) < Math.max(a.x1 - a.x0, b.x1 - b.x0));
}

/** Whether a tap is on a number or within its own length of it: a finger is wider than the number, but the next card is much further off. */
function tapsOn(b: Box, tap: { x: number; y: number }): boolean {
  const near = b.x1 - b.x0;
  return tap.x >= b.x0 - near && tap.x <= b.x1 + near && tap.y >= b.y0 - near && tap.y <= b.y1 + near;
}

/**
 * The row a tapped number belongs to, or null for a number not listed yet. "same": it says the same. "misread": that row was
 * tapped and says something else. "unsure": the tap was elsewhere, or the read is only part of the row's number (cut off at
 * the edge of the spot read), so the row must be left alone.
 */
export function rowAtSpot<T extends { read?: ReadCode }>(rows: T[], read: ReadCode, tap: { x: number; y: number }): { row: T; match: "same" | "misread" | "unsure" } | null {
  const there = rows.filter((r) => r.read && sameSpot(r.read, read));
  const same = there.find((r) => r.read?.code === read.code);
  if (same) return { row: same, match: "same" };
  const misread = there.find((r) => r.read && tapsOn(r.read, tap) && !r.read.code.includes(read.code));
  if (misread) return { row: misread, match: "misread" };
  return there.length > 0 ? { row: there[0], match: "unsure" } : null;
}

/** One read per printed number. Where readings of a spot disagree, the fuller number wins (a tile edge cuts digits off), then the surer one. */
export function dedupeReads(reads: ReadCode[]): ReadCode[] {
  const kept: ReadCode[] = [];
  for (const r of [...reads].sort((a, b) => b.code.length - a.code.length || b.confidence - a.confidence)) {
    if (!kept.some((k) => sameSpot(k, r))) kept.push(r);
  }
  return kept;
}

/** Top row first, left to right. Numbers a few text-heights apart are one row of cards; rows of cards are far more than that apart. */
export function readingOrder<T extends Box>(reads: T[]): T[] {
  const rows: T[][] = [];
  let lastY = 0;
  for (const r of [...reads].sort((a, b) => a.y0 - b.y0)) {
    if (rows.length === 0 || r.y0 - lastY > (r.y1 - r.y0) * 8) rows.push([]);
    rows[rows.length - 1].push(r);
    lastY = r.y0;
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x0 - b.x0));
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Overlapping squares covering the picture, so a number cut by one tile's edge is whole in the next. */
export function tileRects(width: number, height: number, size: number, overlap: number): Rect[] {
  const starts = (length: number) => {
    const out = [0];
    while (out[out.length - 1] + size < length) out.push(Math.min(out[out.length - 1] + size - overlap, length - size));
    return out;
  };
  return starts(height).flatMap((top) => starts(width).map((left) => ({ left, top, width: Math.min(size, width), height: Math.min(size, height) })));
}
