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
};

export default nextConfig;
