import type { NextConfig } from "next";

const config: NextConfig = {
  // pages read the small files scripts/build-derived.ts makes from the archive, and the committed findings
  outputFileTracingIncludes: {
    "/": ["./data/derived/**/*"],
    "/findings": ["./data/findings/**/*"],
    "/receipts": ["./data/derived/archive-stats.json"],
  },
  poweredByHeader: false,
  devIndicators: false,
};

export default config;
