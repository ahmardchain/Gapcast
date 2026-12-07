import type { NextConfig } from "next";

const config: NextConfig = {
  // the hourly archive is read at request time by /, /findings and /receipts
  outputFileTracingIncludes: {
    "/": ["./data/archive/derivatives/*.jsonl.gz"],
    "/findings": ["./data/archive/derivatives/*.jsonl.gz"],
    "/receipts": ["./data/archive/derivatives/*.jsonl.gz"],
  },
  poweredByHeader: false,
  devIndicators: false,
};

export default config;
