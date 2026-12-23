// Lazily loads the OpenCV.js WASM runtime.
//
// `@techstark/opencv-js` is only ever `import()`ed inside loadOpenCv(), and
// only the first time it's actually called — never at module load time — so
// a page that never opens the scanner never fetches the .wasm binary.

import type cvModuleDefault from "@techstark/opencv-js";

export type OpenCv = typeof cvModuleDefault;

let cached: Promise<OpenCv> | null = null;

export function loadOpenCv(): Promise<OpenCv> {
  if (!cached) {
    cached = import("@techstark/opencv-js")
      .then((mod) => waitForRuntime(mod.default))
      .catch((error: unknown) => {
        cached = null;
        throw error;
      });
  }
  return cached;
}

// The package's default export is, depending on how far the WASM runtime has
// gotten by the time it's imported: a Promise that resolves to the ready
// instance, the already-ready instance itself (has `.Mat`), or a
// not-yet-ready instance whose `onRuntimeInitialized` callback still needs
// to be awaited. This mirrors the "Basic Usage" pattern documented in
// @techstark/opencv-js's own README for the installed version (5.0.0).
function waitForRuntime(cvModule: OpenCv): Promise<OpenCv> {
  if (cvModule instanceof Promise) {
    return cvModule;
  }
  const candidate = cvModule as OpenCv & {
    Mat?: unknown;
    onRuntimeInitialized?: () => void;
  };
  if (candidate.Mat) {
    return Promise.resolve(cvModule);
  }
  return new Promise((resolve) => {
    candidate.onRuntimeInitialized = () => resolve(cvModule);
  });
}
