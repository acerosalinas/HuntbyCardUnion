// Finds the best card-shaped quadrilateral in a single video frame.
//
// Pipeline: grayscale -> blur -> Canny edges -> contours -> polygon
// approximation -> filter to convex 4-point quads that are large enough and
// card-shaped -> pick the largest. Every OpenCV.js Mat/MatVector allocated
// here is deleted before the function returns, on every exit path, since
// this runs once per video frame in the live scanner.

import type { OpenCv } from "./opencvLoader";
import { CARD_ASPECT_SCORE_THRESHOLD, quadAspectScore, sortCorners, type Corners, type Point } from "./cornerGeometry";

// Longest side, in pixels, that the source canvas is downscaled to before
// detection runs.
export const DETECTION_MAX_DIMENSION = 480;

// A candidate quad's area must be at least this fraction of the source
// canvas's area to be considered a card (filters out small background noise).
export const MIN_CARD_AREA_RATIO = 0.15;

// Detects the single best card-shaped quad in `source`, an already
// downscaled offscreen canvas (longest side == DETECTION_MAX_DIMENSION).
// Returns its four corners, sorted TL/TR/BR/BL, in source's own pixel
// coordinates, or null if no qualifying quad was found.
export function detectCardCorners(cv: OpenCv, source: HTMLCanvasElement): Corners | null {
  const srcMat = cv.imread(source);
  const gray = new cv.Mat();
  const blurred = new cv.Mat();
  const edges = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  const approx = new cv.Mat();

  try {
    cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
    cv.Canny(blurred, edges, 50, 150);
    cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    const sourceArea = source.width * source.height;
    const minArea = sourceArea * MIN_CARD_AREA_RATIO;

    let bestCorners: Corners | null = null;
    let bestArea = 0;

    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      try {
        const perimeter = cv.arcLength(contour, true);
        cv.approxPolyDP(contour, approx, 0.02 * perimeter, true);

        if (approx.rows !== 4) continue;
        if (!cv.isContourConvex(approx)) continue;

        const area = cv.contourArea(approx);
        if (area < minArea) continue;

        const points: Point[] = [];
        for (let p = 0; p < 4; p++) {
          points.push({ x: approx.data32S[p * 2], y: approx.data32S[p * 2 + 1] });
        }
        const corners = sortCorners(points);
        if (quadAspectScore(corners) < CARD_ASPECT_SCORE_THRESHOLD) continue;

        if (area > bestArea) {
          bestArea = area;
          bestCorners = corners;
        }
      } finally {
        contour.delete();
      }
    }

    return bestCorners;
  } finally {
    srcMat.delete();
    gray.delete();
    blurred.delete();
    edges.delete();
    contours.delete();
    hierarchy.delete();
    approx.delete();
  }
}
