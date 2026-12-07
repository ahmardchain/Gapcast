# Gapcast

**What your perp really costs to hold, on every exchange, before you open it.**

> **Headline from our archive:** the same $1,000 SOL short, held for the last 2.1 days, cost **$0.26 on MEXC and $1.60 on Gate**, two venues with deep liquidity ($76M and $512M open interest). The $1.34 gap is $0.74 of funding plus $0.60 of fees. ETH and BTC shorts showed the same pattern ($1.20 and $1.05). Funding was accrued from hourly readings of each venue's reported rate between 2026-12-04 22:53 and 2026-12-07 00:54 UTC (46 snapshots); see [the method and its caveat](#archive-method).

Live app: _URL added after deploy_ · CoinMarketCap API hackathon, Markets & Trading Tools track.

---

## 60-second judge path

1. Open **`/?coin=SOL&side=long&size=1000&days=7`**: a $1,000 SOL long held for 7 days.
2. Read the verdict line, e.g. *"holding it on HTX costs $3.74 more than on Bitget"*. Then the ranked venues, each with fees, funding, total and a 72-hour funding sparkline.
3. Click any underlined number to reach the CMC request behind it (endpoint, params, time, SHA-256), then **View raw JSON**.
4. Flip to **Short**, or type your own taker fee (VIP rate) and watch the ranking change.
5. Open **`/findings`** for the archive headline, and **`/receipts`** for every call and live credit usage.

## Screenshots

| Calculator | Mobile |
| --- | --- |
| ![Calculator](docs/screenshots/calculator-desktop.png) | ![Mobile](docs/screenshots/calculator-mobile.png) |

| Findings | Receipts |
| --- | --- |
| ![Findings](docs/screenshots/findings-desktop.png) | ![Receipts](docs/screenshots/receipts-desktop.png) |

## The problem

A perp trader compares fees, but fees are paid once. Funding is paid every hour or every eight hours for as long as the position is open, and it differs by venue: on the same coin, at the same moment, one exchange charges longs while another pays them. Nobody shows the total bill for *your* size and *your* hold time, across every venue, before you click buy.

## How cost is computed

For each exchange that lists the perp:

```
fees     = size × taker_fee% × 2                         (entry + exit)
funding  = size × funding_rate × hold_hours ÷ interval_hours
           (positive = longs pay; the sign flips for shorts)
total    = fees + funding                                (negative = you get paid)
```

- **Caveat:** funding uses the rate *right now* "if the current rate holds". It won't hold exactly. The sparklines show how much it moved over the last 72 hours.
- **Ranked:** the ~15 venues with the most open interest that have a known funding interval, a reported fee and a fresh rate. Other venues go under *"more venues, thin liquidity"*.
- **Not ranked, with the reason shown in plain words:**
  - funding interval unknown (we only rank venues whose interval is in [`lib/venues.ts`](lib/venues.ts), with a source link each);
  - fee reported as 0/0 ("fee not reported");
  - fee that looks like a fraction rather than a percent (shown as reported, not "corrected");
  - stale or missing rate.
- **Your fee:** leave it empty to use each exchange's base taker fee as reported to CMC, or enter your own rate to apply it to every venue.
- **Crowded side:** CMC's liquidation totals for the coin over 24h and 1h. When ≥70% of liquidations hit one side we say so, and flag it if you are opening into it.

The math lives in [`lib/cost.ts`](lib/cost.ts) and is covered by tests in [`tests/cost.test.ts`](tests/cost.test.ts).

## CMC endpoints used

| Endpoint | Used for |
| --- | --- |
| `/v5/cryptocurrency/derivatives/market-pairs/list/latest` | every perp market for a coin: venue, pair, funding rate, open interest, last updated |
| `/v5/exchange/derivatives/list` | each exchange's maker/taker fee and total open interest |
| `/v5/derivatives/liquidations/cryptocurrency/list/latest` | long/short liquidations per coin (1h, 4h, 24h): the crowded-side warning |
| `/v5/derivatives/liquidations/exchange/list/latest` | liquidations per exchange (archived) |
| `/v1/key/info` | live credit usage on `/receipts` |

All calls are made server-side. The key is read from `CMC_API_KEY` on the server and never reaches the browser, the archive or the repo.

## Proof of real calls

- **Every number links to its request.** Each figure on the calculator links to a receipt with the endpoint, params, request time, CMC's own timestamp, credits charged and a SHA-256 of the response. **View raw JSON** returns the exact response body (`/api/raw/{id}`).
- **`/receipts`** lists every call this server made, plus live credit usage from `/v1/key/info`. At the time of writing: 1,086 of 450,000 monthly credits used.
- **The archive** in [`data/archive/derivatives/`](data/archive/derivatives) holds one gzip line per response per hour, each with its receipt and response hash. One hourly run costs 23 credits; so far there have been 46+ runs with 0 failed calls.
- **Funding units were checked against venue APIs** ([`data/validation/`](data/validation)):
  - Hyperliquid matched exactly (1h interval).
  - OKX matched in units (CMC/venue ratio 0.75–1.02; the gap is timing, since both are moving predicted rates).
  - Binance and Bybit couldn't be checked from our server: they geo-block it (HTTP 451/403).

## What the API made possible / where it got in the way

**Made possible:** one call returns every perp market for a coin across 100+ venues, with funding rate and open interest. One more call gives every exchange's fee schedule. Liquidations split by side make the crowded-side warning a single request. Without CMC this would mean integrating dozens of exchange APIs.

**Got in the way** (each one shapes what Gapcast shows):

- **No funding interval or next funding time.** A rate of 0.01% means very different things at 1h and at 8h. We keep our own [interval table](lib/venues.ts) with sources, and venues outside it are shown but not ranked.
- **No funding history.** That's why we built the hourly archive; the sparklines and `/findings` come from it.
- **Fee anomalies.** About 45 of the venues listing SOL report 0/0 fees (Hyperliquid among them), and a few report values that look like fractions (0.0004) rather than percents. We flag these and don't guess.
- **dYdX funding is null** even though dYdX's own API has a rate.
- **Liquidations by exchange cover only 9 venues.**
- **`crypto_slug=bitcoin` returns pairs where BTC is the quote**, not only the base; we filter on `market_pair_base.crypto_id`.

## Archive method

Each hour, [`scripts/archive-derivatives.ts`](scripts/archive-derivatives.ts) calls CMC for the perp markets of 20 coins, the exchange fee list and both liquidation lists. It appends the trimmed responses, with receipts and SHA-256 hashes, to `data/archive/derivatives/YYYY-MM-DD.jsonl.gz` (append-only gzip members) and commits them.

For `/findings`, [`lib/findings.ts`](lib/findings.ts):

1. Takes each venue's best stablecoin pair (USDT, then USDC, then USD).
2. Keeps venues with a known interval, a reported fee, a rate in at least 80% of snapshots and at least $50M average open interest.
3. Accrues funding between consecutive snapshots as `size × rate × hours_elapsed ÷ interval` and adds taker fees × 2.
4. Reports the biggest gap between two venues whose open interest is within 10× of each other.

**This is an estimate, not a ledger.** CMC's rate is each venue's current (predicted) rate, which moves during the interval, while venues charge only at fixed settlement times. A short-lived spike can therefore count here and never be settled. Example: on 2026-12-05 around 10:00 UTC, Gate's predicted rate for BTC, ETH and SOL dropped to about −0.14% to −0.20% per 8h for a few hours, and that accounts for roughly $0.35 of Gate's SOL-short cost above. Hours missed before 2026-12-05 07:54 UTC are filled by carrying the last reading forward.

## Setup

```bash
npm ci
cp .env.example .env.local        # then put your key in CMC_API_KEY (never commit it)
npm run dev                       # http://localhost:3000
npm test                          # 75 tests: cost math, ranking, exclusions, archive replay
npm run archive:derivatives       # one archive snapshot (23 credits)
npx tsx scripts/bill.ts SOL long 1000 168   # a bill from the latest snapshot, no API call
npx tsx scripts/headline.ts                 # recompute the /findings headline
```

The hourly archive runs as a GitHub Action ([`.github/workflows/archive.yml`](.github/workflows/archive.yml)) using the `CMC_API_KEY` Actions secret. Deployed on Vercel with `CMC_API_KEY` set as an environment variable.

## Limits

- Funding is projected from today's rate; real funding will differ. That's why we show sparklines, not a promise.
- Base taker fees only. VIP tiers, rebates, spread and slippage aren't included (enter your own fee to approximate tiers).
- Only venues in our interval table are ranked, roughly 10 major exchanges. CMC lists many more, which we show unranked rather than guess.
- The archive has about 2 days of history at submission. The headline is small in dollars ($1.34 per $1,000 over 2 days, about 0.13%), but it scales with size and hold time.
- 20 coins in the selector.
- Not financial advice.

## AI-tool usage

Built with Claude Code (Anthropic) as a pair programmer: code, tests, the archive pipeline and this README were written in that session under the author's direction and review. Every data point comes from real CoinMarketCap API calls; nothing is mocked or invented, and failures are shown as failures.
