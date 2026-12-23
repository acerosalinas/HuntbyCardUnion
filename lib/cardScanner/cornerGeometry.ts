export type Point = { x: number; y: number };

// Always ordered: top-left, top-right, bottom-right, bottom-left.
export type Corners = [Point, Point, Point, Point];

// Standard trading-card ratio (width : height = 2.5 : 3.5).
export const CARD_ASPECT_RATIO = 2.5 / 3.5;

// Minimum quadAspectScore for a quad to be treated as a card candidate.
export const CARD_ASPECT_SCORE_THRESHOLD = 0.85;

export function sortCorners(points: Point[]): Corners {
  const bySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const byDiff = [...points].sort((a, b) => a.y - a.x - (b.y - b.x));
  const tl = bySum[0];
  const br = bySum[bySum.length - 1];
  const tr = byDiff[0];
  const bl = byDiff[byDiff.length - 1];
  return [tl, tr, br, bl];
}

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

// 1 = exact card ratio, 0 = as different as possible. Uses edge lengths so a
// rotated card scores the same as an upright one.
export function quadAspectScore(corners: Corners): number {
  const [tl, tr, br, bl] = corners;
  const width = (dist(tl, tr) + dist(bl, br)) / 2;
  const height = (dist(tl, bl) + dist(tr, br)) / 2;
  const ratio = Math.min(width, height) / Math.max(width, height);
  return 1 - Math.min(1, Math.abs(ratio - CARD_ASPECT_RATIO) / CARD_ASPECT_RATIO);
}

export function scaleCorners(
  corners: Corners,
  from: { width: number; height: number },
  to: { width: number; height: number },
): Corners {
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  return corners.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Corners;
}
