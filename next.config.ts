import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Server Actions default to a 1MB body limit. Bulk Upload sends up to 30 photos in one request; each is shrunk in the
      // browser first (about 1.5MB) and capped at MAX_IMAGE_BYTES (4MB) in lib/imageAccept.ts, so 64MB covers it. It was
      // 650MB, which let a single request use more memory than a small host has.
      bodySizeLimit: "64mb",
    },
  },
  turbopack: {
    resolveAlias: {
      // @techstark/opencv-js's bundled opencv.js has a dead `ENVIRONMENT_IS_NODE` branch that calls
      // require("fs") / require("crypto"). That branch never runs in the browser (lib/cardScanner/opencvLoader.ts
      // only dynamically imports this package client-side), but Turbopack still statically resolves the require
      // calls and fails the build. Aliasing both to `false` tells Turbopack to treat them as empty modules instead
      // of trying to resolve real Node built-ins, matching Turbopack's documented resolveAlias option.
      fs: false,
      crypto: false,
    },
  },
};

export default nextConfig;
