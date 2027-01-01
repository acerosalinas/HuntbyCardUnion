import assert from "node:assert/strict";
import { test } from "node:test";
import { openCardPhoto, scanTiles, startWithin } from "../../lib/tracker/readCardNumbers";

const never = () => new AbortController().signal;

test("a failing tile keeps what the other tiles read", async () => {
  const parts: number[] = [];
  const read = async (tile: number) => {
    if (tile === 2) throw new Error("boom");
    return [tile];
  };
  assert.deepEqual(await scanTiles([1, 2, 3], read, never(), (part) => parts.push(part)), { reads: [1, 3], failed: 1 });
  assert.deepEqual(parts, [1, 2, 3]);
});

test("stopping returns what has been read so far", async () => {
  const abort = new AbortController();
  const read = async (tile: number) => {
    if (tile === 2) {
      abort.abort();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return [tile];
  };
  assert.deepEqual(await scanTiles([1, 2, 3], read, abort.signal, () => {}), { reads: [1], failed: 0 });
});

function fakeWorker() {
  const worker = { ended: 0, terminate: async () => void worker.ended++ };
  return worker;
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

test("a worker that arrives after the time limit is ended", async () => {
  const worker = fakeWorker();
  const late = () => new Promise<typeof worker>((resolve) => setTimeout(() => resolve(worker), 50));
  await assert.rejects(startWithin(late, async () => {}, 1), /too long/);
  await settled();
  assert.equal(worker.ended, 1);
});

test("a worker whose setup fails is ended", async () => {
  const worker = fakeWorker();
  await assert.rejects(
    startWithin(async () => worker, async () => Promise.reject(new Error("bad setup")), 1000),
    /bad setup/,
  );
  await settled();
  assert.equal(worker.ended, 1);
});

test("a worker that starts properly is left running", async () => {
  const worker = fakeWorker();
  assert.equal(await startWithin(async () => worker, async () => {}, 1000), worker);
  assert.equal(worker.ended, 0);
});

test("stopping before the scan starts ends it without waiting for the reader to download", { timeout: 2000 }, async (t) => {
  const realBitmap = globalThis.createImageBitmap;
  t.after(() => void (globalThis.createImageBitmap = realBitmap));
  globalThis.createImageBitmap = (async () => ({ width: 1000, height: 800, close: () => {} })) as unknown as typeof createImageBitmap;
  const reader = await openCardPhoto(new File([], "cards.jpg"), false);
  assert.deepEqual(await reader.scan(AbortSignal.abort(), () => assert.fail("nothing should be read")), { reads: [], failed: 0 });
});
