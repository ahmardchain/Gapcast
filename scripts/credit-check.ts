/**
 * One-time check (not a data source): what do the endpoints we list as free really cost?
 * Reads the account's credit usage from /v1/key/info, calls /v1/cryptocurrency/map the two
 * ways the app does (one symbol; one page of the active list), waits, reads usage again,
 * and records CMC's own status.credit_count for every call. Writes
 * data/validation/credit-check-<time>.json, which npm run findings cites in the README.
 *
 *   npm run credit:check
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "../lib/cmc";

const cmc = createClient();
const usage = (b: any) => ({ day: b?.data?.usage?.current_day?.credits_used ?? null, month: b?.data?.usage?.current_month?.credits_used ?? null });

async function main() {
  const before = await cmc.get("/v1/key/info");
  const calls = [
    await cmc.get("/v1/cryptocurrency/map", { symbol: "BTC" }),
    await cmc.get("/v1/cryptocurrency/map", { listing_status: "active", start: 1, limit: 5000 }),
  ];
  await new Promise((r) => setTimeout(r, 20_000)); // let the usage counter catch up
  const after = await cmc.get("/v1/key/info");
  const rows = [before, ...calls, after].map((r) => ({ endpoint: r.receipt.endpoint, params: r.receipt.params, http_status: r.receipt.http_status, credit_count: r.receipt.credit_count, requested_at: r.receipt.requested_at }));
  const out = {
    checked_at: new Date().toISOString(),
    note: "credit_count is CMC's own status.credit_count for each call. usage = /v1/key/info credits_used before the map calls and 20 s after.",
    calls: rows,
    usage_before: usage(before.body),
    usage_after: usage(after.body),
    credits: {
      "/v1/cryptocurrency/map": Math.max(...calls.map((c) => c.receipt.credit_count ?? NaN)),
      "/v1/key/info": Math.max(before.receipt.credit_count ?? NaN, after.receipt.credit_count ?? NaN),
    },
  };
  const dir = join(process.cwd(), "data", "validation");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `credit-check-${out.checked_at.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
  console.log(file.replace(process.cwd() + "/", ""), JSON.stringify(out.credits), "usage", out.usage_before, "->", out.usage_after);
}
main();
