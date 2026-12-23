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
