// Perspective-corrects a detected card quad into a canonical upright
// rectangle and runs LAB-space CLAHE (lightness only) to even out lighting
// without touching color. Every OpenCV.js Mat/MatVector/CLAHE allocated
// here is deleted before the function returns, on every exit path —
// including if an allocation call itself throws (e.g. getPerspectiveTransform
// on a degenerate quad) — matching detectCard.ts's discipline since this
// also runs on every capture.

import type { OpenCv } from "./opencvLoader";
import type { Corners, Point } from "./cornerGeometry";

// Canonical warped output size (2.5:3.5 card ratio).
export const WARPED_CARD_WIDTH = 1000;
export const WARPED_CARD_HEIGHT = 1400;

const CLAHE_CLIP_LIMIT = 2.0;
const CLAHE_TILE_GRID_SIZE = 8;

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

// Task 1's sortCorners picks TL/TR/BR/BL using x+y / y-x sums, which holds
// up for a roughly axis-aligned quad but can shift every label by one
// position (TL, TR, BR, BL) once the card is rotated much past 45-50
// degrees — still a valid clockwise cycle with no duplicate corners, but
// the wrong physical corner is now under each label.
//
// That one-position shift swaps which pair of opposite edges is treated as
// "width" (TL-TR / BL-BR) versus "height" (TL-BL / TR-BR). The destination
// rectangle below is portrait (WARPED_CARD_WIDTH < WARPED_CARD_HEIGHT), so
// if the quad's own width-labeled edge is longer than its height-labeled
// edge, the labels must be off by one: warping with them as-is would
// squash the card's long edge into the output's short dimension, coming
// out landscape/rotated inside the portrait canvas.
//
// A cyclic rotation of the four corners by one position swaps which edge
// pair maps to width versus height, so re-running the width/height
// comparison afterward always agrees with the destination rectangle's
// orientation (whether the detector's true shift was +1 or +3 positions —
// both are odd shifts and so both get corrected by a single +1 rotation;
// only a +2/180-degree shift, which the brief doesn't ask this task to
// resolve, could leave the image upside-down while still width/height
// correct, since it is not a width/height swap at all).
function correctCornerOrientation(corners: Corners): Corners {
  const [tl, tr, br, bl] = corners;
  const width = (dist(tl, tr) + dist(bl, br)) / 2;
  const height = (dist(tl, bl) + dist(tr, br)) / 2;
  if (width > height) {
    return [tr, br, bl, tl];
  }
  return corners;
}

// Warps the card at `corners` (in `frame`'s own pixel coordinates) out of
// `frame` into a new WARPED_CARD_WIDTH x WARPED_CARD_HEIGHT canvas, then
// evens out lighting via CLAHE on the L channel of a LAB conversion, never
// touching the a/b color channels.
export function warpAndEnhanceCard(cv: OpenCv, frame: HTMLCanvasElement, corners: Corners): HTMLCanvasElement {
  const [tl, tr, br, bl] = correctCornerOrientation(corners);

  // Every allocation below — including the ones that can themselves throw,
  // such as getPerspectiveTransform on a degenerate/near-collinear quad —
  // happens inside this try so the finally below can never be skipped
  // while something already allocated is left undeleted.
  let srcMat: ReturnType<OpenCv["imread"]> | undefined;
  let srcPoints: ReturnType<OpenCv["matFromArray"]> | undefined;
  let dstPoints: ReturnType<OpenCv["matFromArray"]> | undefined;
  let transform: ReturnType<OpenCv["getPerspectiveTransform"]> | undefined;
  let warpedRgba: InstanceType<OpenCv["Mat"]> | undefined;
  let warpedRgb: InstanceType<OpenCv["Mat"]> | undefined;
  let lab: InstanceType<OpenCv["Mat"]> | undefined;
  let labPlanes: InstanceType<OpenCv["MatVector"]> | undefined;
  let enhancedL: InstanceType<OpenCv["Mat"]> | undefined;
  let mergedLab: InstanceType<OpenCv["Mat"]> | undefined;
  let enhancedRgb: InstanceType<OpenCv["Mat"]> | undefined;
  let clahe: InstanceType<OpenCv["CLAHE"]> | undefined;
  let lChannel: InstanceType<OpenCv["Mat"]> | undefined;

  try {
    srcMat = cv.imread(frame);
    srcPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y]);
    dstPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0,
      WARPED_CARD_WIDTH, 0,
      WARPED_CARD_WIDTH, WARPED_CARD_HEIGHT,
      0, WARPED_CARD_HEIGHT,
    ]);
    transform = cv.getPerspectiveTransform(srcPoints, dstPoints);
    warpedRgba = new cv.Mat();
    warpedRgb = new cv.Mat();
    lab = new cv.Mat();
    labPlanes = new cv.MatVector();
    enhancedL = new cv.Mat();
    mergedLab = new cv.Mat();
    enhancedRgb = new cv.Mat();
    clahe = new cv.CLAHE(CLAHE_CLIP_LIMIT, new cv.Size(CLAHE_TILE_GRID_SIZE, CLAHE_TILE_GRID_SIZE));

    cv.warpPerspective(
      srcMat,
      warpedRgba,
      transform,
      new cv.Size(WARPED_CARD_WIDTH, WARPED_CARD_HEIGHT),
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT,
      new cv.Scalar(),
    );

    // imread() on a canvas yields RGBA; COLOR_RGB2Lab needs a 3-channel
    // input, so drop the alpha channel first.
    cv.cvtColor(warpedRgba, warpedRgb, cv.COLOR_RGBA2RGB);
    cv.cvtColor(warpedRgb, lab, cv.COLOR_RGB2Lab);

    cv.split(lab, labPlanes);
    lChannel = labPlanes.get(0);
    clahe.apply(lChannel, enhancedL);
    // lChannel shares its pixel buffer with the entry stored inside
    // labPlanes (Mat's copy constructor is shallow/refcounted), so writing
    // into it in place — same size and type, so no reallocation — updates
    // the vector's channel 0 too, ready for merge below.
    enhancedL.copyTo(lChannel);

    cv.merge(labPlanes, mergedLab);
    cv.cvtColor(mergedLab, enhancedRgb, cv.COLOR_Lab2RGB);

    const outputCanvas = document.createElement("canvas");
    outputCanvas.width = WARPED_CARD_WIDTH;
    outputCanvas.height = WARPED_CARD_HEIGHT;
    cv.imshow(outputCanvas, enhancedRgb);
    return outputCanvas;
  } finally {
    srcMat?.delete();
    srcPoints?.delete();
    dstPoints?.delete();
    transform?.delete();
    warpedRgba?.delete();
    warpedRgb?.delete();
    lab?.delete();
    lChannel?.delete();
    labPlanes?.delete();
    enhancedL?.delete();
    mergedLab?.delete();
    enhancedRgb?.delete();
    clahe?.delete();
  }
}
