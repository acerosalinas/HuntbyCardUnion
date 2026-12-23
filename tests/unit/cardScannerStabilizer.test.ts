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
