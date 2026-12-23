import type { Corners, Point } from "./cornerGeometry";

// Number of consecutive frames that must agree before the card counts as steady.
export const STABILIZER_HISTORY_SIZE = 8;

// Max allowed pixel movement, per corner, across the history window.
export const STABILIZER_PIXEL_TOLERANCE = 10;

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

// Tracks per-frame corner detections and reports when they have held steady.
// A null frame (no card detected) is kept in the window, so it blocks
// stability until the window refills with good frames.
export class CornerStabilizer {
  private history: (Corners | null)[] = [];

  push(corners: Corners | null): void {
    this.history.push(corners);
    if (this.history.length > STABILIZER_HISTORY_SIZE) this.history.shift();
  }

  isStable(): boolean {
    if (this.history.length < STABILIZER_HISTORY_SIZE) return false;
    if (this.history.some((frame) => frame === null)) return false;
    const frames = this.history as Corners[];
    for (let corner = 0; corner < 4; corner++) {
      for (let i = 0; i < frames.length; i++) {
        for (let j = i + 1; j < frames.length; j++) {
          if (dist(frames[i][corner], frames[j][corner]) > STABILIZER_PIXEL_TOLERANCE) return false;
        }
      }
    }
    return true;
  }

  current(): Corners | null {
    if (this.history.length === 0) return null;
    return this.history[this.history.length - 1];
  }
}
