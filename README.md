<div align="center">

<img src="docs/logo.svg" width="88" alt="Gapcast logo" />

# Gapcast

**See the bill before you open the trade.**

Perp traders pick an exchange by its trading fee, but the bigger cost is **funding**: charged every 1, 4 or 8 hours for as long as the position is open, and different on every venue. Nobody shows that bill before you trade. Gapcast does: fees plus funding, for your size and hold time, on every major exchange CoinMarketCap lists for that perp: up to 10 ranked cheapest first, every other venue shown with the reason it isn't ranked. Underneath is an hourly archive of CMC's derivatives data, which CMC itself does not keep.

[![Live app](https://img.shields.io/badge/Live%20app-gapcast.vercel.app-67ff9a?style=for-the-badge)](https://gapcast.vercel.app)
[![Demo video](https://img.shields.io/badge/Demo%20video-watch-ff7d95?style=for-the-badge)](https://youtu.be/Xy6Ap5ajSqQ)
[![CI](https://github.com/ahmardchain/Gapcast/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmardchain/Gapcast/actions/workflows/ci.yml)
[![Hourly archive](https://github.com/ahmardchain/Gapcast/actions/workflows/archive.yml/badge.svg)](https://github.com/ahmardchain/Gapcast/actions/workflows/archive.yml)
![Endpoints](https://img.shields.io/badge/CMC%20endpoints-11-67ff9a)
![License](https://img.shields.io/badge/license-MIT-9a9b9e)

</div>

| | |
| --- | --- |
| **Live app** | **[gapcast.vercel.app](https://gapcast.vercel.app)** · [SOL example](https://gapcast.vercel.app/?coin=SOL&side=long&size=1000&days=7) |
| **Findings** | [gapcast.vercel.app/findings](https://gapcast.vercel.app/findings) · [data/findings/findings.json](data/findings/findings.json) |
| **Receipts** | [gapcast.vercel.app/receipts](https://gapcast.vercel.app/receipts): every CMC call with its params, credits and response hash |
| **Archive** | [data/archive/derivatives/](data/archive/derivatives) (hourly, gzip JSONL) |
| <a id="demo-video"></a>**Demo video** | [https://youtu.be/Xy6Ap5ajSqQ](https://youtu.be/Xy6Ap5ajSqQ) (2 min, captions) |
| **Track** | [CoinMarketCap API hackathon](https://dorahacks.io/hackathon/coinmarketcap-api-202611/detail), **Markets and Trading Tools** |

## The problem

Perp traders choose an exchange by its trading fee. That fee is paid once. **Funding** is charged every 1, 4 or 8 hours for as long as the position is open, and it differs by venue: on the same coin at the same moment, one exchange charges longs while another pays them.

- **Nobody shows the total.** No screen prices *your* size and *your* hold time on every venue before you click buy.
- **Nobody keeps the history.** CoinMarketCap has every venue's current rate in one API but no record of yesterday's, so you can't see what a venue actually charged.
- **Nobody says how often.** CMC gives the rate but not the funding interval, and a contract that settles every 4 hours, read as 8, is priced at half its real cost.

So traders overpay on the venue they already use without ever seeing it. Here is by how much.

## What it found

<!-- findings:start -->
> **Same $1,000 BTC short, same 43 hours: HTX charged 8× what MEXC did, a funding gap worth ~23% a year (annualised from 6 HTX and 6 MEXC settlements).**
>
> HTX $2.18, MEXC $0.26: $1.92 more on $1,000. At 10× leverage (an example), that gap is 1.9% of the $100 margin.

From 56 hourly snapshots of CoinMarketCap's derivatives data (2026-12-04 22:53 UTC → 2026-12-09 08:00 UTC). Recompute with `npm run findings`. Holding costs and persistence use 2026-12-05 07:54 UTC → 2026-12-07 02:26 UTC, the archive's longest gap-free hourly stretch: the run before it (2026-12-05 02:54 UTC) is 5 h earlier and the run after it (2026-12-07 12:02 UTC) is 9 h 35 min later, more than 70 min, so settlements in between would have no reading.

| Finding | Result | Window | Data |
| --- | --- | --- | --- |
| **Same position, different bill** | Holding the same $1,000 BTC short for 43 hours cost $1.92 more on HTX ($2.18) than on MEXC ($0.26). Both liquid. $1.12 of the gap is funding charged at 6 real settlements, $0.80 is fees. BTC, ETH and SOL, long and short, are in the table below. | 2026-12-05 07:54 UTC → 2026-12-07 02:26 UTC | [findings.json](https://github.com/ahmardchain/Gapcast/blob/main/data/findings/findings.json), [every settlement](https://github.com/ahmardchain/Gapcast/blob/main/data/findings/headline-settlements.json) |
| **Does the cheapest venue stay cheapest?** | Sometimes. BTC long: HTX was cheapest 40 of 45 hours. BTC short: the cheapest venue changed 19 times in 45 hours. | 2026-12-05 07:54 UTC → 2026-12-07 02:26 UTC | [findings.json](https://github.com/ahmardchain/Gapcast/blob/main/data/findings/findings.json) |
| **Problems in CMC's own data** | 49 of 120 derivatives exchanges report fees as 0/0; 1 reports fees that look like fractions (AEGET); 23 of 8,786 perp markets have no funding rate; 7 markets mapped to the wrong coin (e.g. gate DOGE/USDT → id 32778, not 74); no funding interval, though 43% of 5,880 contracts are not on 8h. | snapshot 2026-12-09 08:00 UTC | [findings.json](https://github.com/ahmardchain/Gapcast/blob/main/data/findings/findings.json), [intervals](https://github.com/ahmardchain/Gapcast/blob/main/data/intervals/latest.json), [validation](https://github.com/ahmardchain/Gapcast/blob/main/data/validation/funding-check-2026-12-05T02-12-52-194Z.json) |

**Same position, every coin and side** (2026-12-05 07:54 UTC → 2026-12-07 02:26 UTC). Funding gap a year = funding gap ÷ size × 8,760 ÷ hours in the window, annualised from real settlements. 10× leverage is an example, not a recommendation.

| Position | Cheapest | Most expensive | Gap | Reading | Funding gap, % a year | Gap ÷ margin at 10× |
| --- | --- | --- | --- | --- | --- | --- |
| BTC long | HTX $0.22 | KuCoin $1.49 | $1.27 | KuCoin charged 7× what HTX did | 26% | 1.3% |
| BTC short | MEXC $0.26 | HTX $2.18 | $1.92 | HTX charged 8× what MEXC did | 23% | 1.9% |
| ETH long | MEXC $0.53 | HTX $1.60 | $1.07 | HTX charged 3× what MEXC did | 5.6% | 1.1% |
| ETH short | MEXC $0.27 | Bitget $1.40 | $1.13 | Bitget charged 5× what MEXC did | 6.9% | 1.1% |
| SOL long | MEXC $0.51 | HTX $1.30 | $0.79 | HTX charged 2.6× what MEXC did | −0.1% | 0.8% |
| SOL short | MEXC $0.29 | Bitget $1.60 | $1.31 | Bitget charged 5× what MEXC did | 11% | 1.3% |
<!-- findings:end -->

Each number is recomputed from the archive by [`scripts/findings.ts`](scripts/findings.ts) using [`lib/findings.ts`](lib/findings.ts) (unit-tested in [`tests/findings.test.ts`](tests/findings.test.ts)). The same file drives `/findings` and this table.

## Try it in 60 seconds

1. Open **[gapcast.vercel.app/?coin=SOL&side=long&size=1000&days=7](https://gapcast.vercel.app/?coin=SOL&side=long&size=1000&days=7)**: a $1,000 SOL long held for 7 days.
2. Read the verdict line, e.g. <!-- verdict:start -->“$1,000 SOL long, 7 days: holding it on HTX costs $2.90 more than on KuCoin.” (when the screenshot was taken, 2026-12-09 08:02 UTC)<!-- verdict:end -->, then the ranked venues, each with fees, funding, total, a link to the venue's own fee schedule and a 72-hour funding sparkline from our archive.
3. Type **any** coin: `wif`, `ethena`, `TON`, `dogwifhat`. It is resolved through CMC's coin map and priced live. A coin with no perps says so.
4. Click any underlined number to reach the CMC request behind it (endpoint, params, time, credits, SHA-256), then **View raw JSON**.
5. Open **`/findings`** for the archive results and **`/receipts`** for every call and live credit usage.

## Screenshots

| Calculator | Any coin |
| --- | --- |
| ![Calculator: $1,000 SOL long for 7 days, every liquid venue ranked cheapest first](docs/screenshots/calculator-desktop.png) | ![Calculator for WIF](docs/screenshots/calculator-any-coin.png) |
| **Findings** | **Receipts** |
| ![Findings from the archive](docs/screenshots/findings-desktop.png) | ![Every CMC call with its receipt](docs/screenshots/receipts-desktop.png) |
| **Mobile** | |
| ![Mobile calculator](docs/screenshots/calculator-mobile.png) | |

## What is unusual about this entry

- **It builds the history CMC doesn't have.** Every hour since 2026-12-04 we record every perpetual on 10 major venues (about 6,700 contracts) plus 20 coins across all venues, with the CMC receipt for each response. The findings are settlement-by-settlement replays of that archive, not projections.
- **It reads each contract's funding interval from the venue itself.** CMC gives a rate but not how often it is charged. About 43% of contracts are *not* on 8 hours; assuming 8h misprices a 4h contract by half. We fetch the interval from seven venue APIs daily ([data/intervals/](data/intervals)).
- **It shows CMC's own data problems, with evidence.** Fees reported as 0/0, markets mapped to the wrong coin, missing funding rates. They are listed on `/findings` and in the table above as feedback, and the calculator never guesses past them: a venue it can't price honestly is listed with the reason.
- **Every figure has a receipt.** Endpoint, params, request time, CMC's timestamp, credits and a hash of the response, for the live page and the archive alike. Failed calls are shown as failures.
- **Any coin, live.** Not a fixed list: what you type is resolved through `/v1/cryptocurrency/map` and priced with a fresh call (60-second cache).

## How the cost is computed

For each venue that lists the perp:

```
fees     = size × taker_fee% × 2                        (open and close as taker)
funding  = size × funding_rate × hold_hours ÷ interval_hours
           (positive rate: longs pay; the sign flips for shorts)
total    = fees + funding                               (negative = you are paid)
```

The calculator projects funding **if the current rate holds** for the whole hold time. The findings don't project; they replay what each venue actually charged at each settlement.

<!-- example:start -->
**Worked example**: the [calculator screenshot](docs/screenshots/calculator-desktop.png), taken 2026-12-09 08:02:16 UTC ($1,000 SOL long, 7 days = 168 hours; CMC data requested 2026-12-09 08:02:13 UTC). Inputs and receipts: [docs/screenshots/calculator-desktop.json](docs/screenshots/calculator-desktop.json).

**KuCoin** (SOL/USDT): CMC funding_rate −0.000038 per 8h (shown as −0.0038%), base taker fee 0.06%.  
Fees = 1,000 × 0.06% × 2 = **$1.20**. Funding = 1,000 × −0.000038 × 168 ÷ 8 = −0.798 ≈ **−$0.80** (longs are paid). Total = 1.2 + (−0.798) = 0.402 ≈ **$0.40**.

**HTX** (SOL/USDT): CMC funding_rate 0.0001 per 8h (shown as 0.01%), base taker fee 0.06%.  
Fees = 1,000 × 0.06% × 2 = **$1.20**. Funding = 1,000 × 0.0001 × 168 ÷ 8 = 2.1 ≈ **$2.10** (longs pay). Total = 1.2 + (2.1) = 3.3 ≈ **$3.30**.

Gap = 3.3 − (0.402) = 2.898 ≈ **$2.90**. The page's verdict line: “$1,000 SOL long, 7 days: holding it on HTX costs $2.90 more than on KuCoin.”
<!-- example:end -->

A venue is **ranked** when it has a funding rate, an interval we can verify, a fee reported as a percent and at least $1M open interest (top 15 by open interest). Others are listed under *thin liquidity* or *not ranked* with the reason in plain words. Enter your own taker fee to apply a VIP rate to every venue. The math is in [`lib/cost.ts`](lib/cost.ts) ([tests](tests/cost.test.ts)).

## CMC endpoints used

| # | Endpoint | Params | Purpose | Credits per call (CMC's `credit_count`) |
| --- | --- | --- | --- | --- |
| 1 | `/v5/cryptocurrency/derivatives/market-pairs/list/latest` | `crypto_id`, `category=perpetual`, `limit=1000` | Every perp market for a coin: venue, pair, funding rate, open interest, volume. The core of the bill (live) and of the 20-coin archive. | 1 |
| 2 | `/v5/exchange/derivatives/market-pairs/list/latest` | `exchange_slug`, `category=perpetual`, `limit=1000`, `start` | Every perp on one venue, paged. Archives all ~6,700 contracts on the 10 ranked venues each hour. | 2–4 per venue (34 for all 10) |
| 3 | `/v5/exchange/derivatives/list` | `limit=500` | Each exchange's maker/taker fee and open interest. Fees in the bill; the 0/0-fee finding. | 1 |
| 4 | `/v5/derivatives/liquidations/cryptocurrency/list/latest` | `limit=250` | Long/short liquidations per coin (1h, 4h, 24h): the crowded-side warning. | 1 |
| 5 | `/v5/derivatives/liquidations/quotes/latest` | none | Market-wide liquidations: tells a crowded coin from a market-wide flush. | 1 |
| 6 | `/v5/derivatives/liquidations/exchange/list/latest` | none | Liquidations by exchange (archived hourly). | 1 |
| 7 | `/v1/cryptocurrency/map` | `symbol`, or `listing_status=active&start&limit=5000` | Resolves whatever the user types (ticker, name, slug) to a CMC id. | 0 |
| 8 | `/v2/cryptocurrency/quotes/latest` | `id` | Spot price and 24h change in the coin header. | 1 |
| 9 | `/v2/cryptocurrency/info` | `id` | Coin logo. | 1 (cached 24h) |
| 10 | `/v1/exchange/info` | `slug=binance,bybit,…` | Venue logos and each venue's own fee-schedule page, for VIP rates CMC doesn't carry. | 1 (cached 24h) |
| 11 | `/v1/key/info` | none | Live credit usage on `/receipts`. | 0 |

<!-- budget:start -->**Budget** (450,000 credits a month): the latest hourly archive run (2026-12-09 08:00 UTC) cost **57 credits** by the `credit_count` on its receipts (34 per-venue + 20 per-coin + 1 fees + 2 liquidations), about **41,600 a month, 9.3% of the plan**. `/v1/cryptocurrency/map` and `/v1/key/info` cost 0 and 0 credits by CMC's own `credit_count`, and the account's usage didn't move across the check (461 → 461 credits used that day; [credit-check-2026-12-07T02-56-11-821Z.json](data/validation/credit-check-2026-12-07T02-56-11-821Z.json), `npm run credit:check`).<!-- budget:end --> A calculator view costs at most 7 credits and is cached for 60 seconds. All calls are server-side; the key never reaches the browser, the archive or the repo.

## Proof of a real API call

The client ([`lib/cmc.ts`](lib/cmc.ts)) sends the key as a header and builds a receipt for every response; it refuses to build one that contains the key.

```ts
const headers: Record<string, string> = { Accept: "application/json" };
if (apiKey) headers["X-CMC_PRO_API_KEY"] = apiKey;
const res = await fetchImpl(buildUrl(endpoint, params), { headers });
// → { endpoint, params, url, requested_at, http_status, error_code, credit_count, elapsed_ms } + sha256(body)
```

A real response, trimmed to one market ([full file](data/probe-derivatives/05_crypto_deriv_pairs_SOL.json)):

```json
GET /v5/cryptocurrency/derivatives/market-pairs/list/latest?crypto_symbol=SOL&category=perpetual&limit=1000
{
  "status": { "timestamp": "2026-12-04T22:52:15.220Z", "error_code": "0", "credit_count": 1 },
  "data": {
    "crypto_id": 5426, "symbol": "SOL", "num_market_pairs": 155,
    "market_pairs": [{
      "market_pair_symbol": "SOL/USDT", "category": "perpetual", "fee_type": "percentage",
      "exchange": { "exchange_id": 270, "exchange_name": "Binance", "exchange_slug": "binance" },
      "exchange_reported_quotes": [{
        "convert_symbol": "USD", "price": 55.64, "open_interest": 603681033.6544,
        "volume_24h_quote": 3439275273.3194, "index_price": 55.79532963,
        "funding_rate": 8.253e-05, "last_updated": "2026-12-04T22:51:17.000Z"
      }]
    }]
  }
}
```

Every archive line carries the same receipt and the response hash ([data/archive/derivatives/](data/archive/derivatives)); `/receipts` on the live app lists the latest calls and credit usage.

## What the CMC API made possible, and where it got in the way

**Made possible.** One call returns every perp market for a coin across 100+ venues with funding rate and open interest; another returns a venue's entire perp list. One more gives every exchange's fee schedule. Liquidations split by side make the crowded-side warning a single request, and the free coin map lets users type anything. Without CMC this would mean integrating dozens of exchange APIs.

**Got in the way** (each item shapes what Gapcast shows, and is offered as feedback):

- **No funding interval or next funding time.** A rate of 0.01% means very different things at 1h and 8h, and 43% of contracts aren't on 8h. We read intervals from the venues and leave out what we can't verify.
- **No funding or open-interest history.** That's why the archive exists.
- **Fees reported as 0/0** on many derivatives exchanges (Hyperliquid among them), and one venue's fees look like fractions (0.0004) rather than percents. We flag these and don't guess.
- **Markets mapped to the wrong coin.** Gate DOGE/USDT (about $126M open interest) is mapped to CMC id 32778 instead of 74 (Dogecoin), so the per-coin endpoint leaves it out; the archive found 7 such markets.
- **Missing funding rates**, e.g. dYdX returns `null` for every market though dYdX's own API has a rate.
- **`crypto_slug=bitcoin` also returns pairs where BTC is the quote**; we filter on `market_pair_base.crypto_id`. Querying by `crypto_id` avoids slug renames (Toncoin's CMC symbol is now GRAM).

## Archive method

Each hour, [`scripts/archive-derivatives.ts`](scripts/archive-derivatives.ts) (GitHub Actions, [`.github/workflows/archive.yml`](.github/workflows/archive.yml)) calls endpoints 1–4 and 6 and appends the trimmed responses, each with its receipt and SHA-256, to `data/archive/derivatives/YYYY-MM-DD.jsonl.gz` (append-only gzip members), then commits them. Once a day [`scripts/fetch-intervals.ts`](scripts/fetch-intervals.ts) stores every contract's funding interval from the venues' own APIs.

[`lib/findings.ts`](lib/findings.ts) then:

1. Takes each venue's market for the coin (USDT, then USDC, then USD, else the most open interest).
2. Keeps **liquid** venues: mean open interest ≥ $10M, mean 24h volume ≥ $10M, a verified interval, and a fee reported as a percent.
3. **Replays settlements.** For every settlement time (UTC multiples of the contract's interval) it takes the last archived reading in the hour before; funding due = size × rate. A settlement with no reading is missing, not guessed; a venue needs 90% coverage.
4. Adds taker fees × 2 and compares venues for the same position.

## Architecture

```mermaid
flowchart TD
  CMC[(CoinMarketCap API)]
  V[(Venue APIs: funding intervals)]
  GA[GitHub Actions, hourly] -->|5 endpoints, 57 credits| CMC
  GA --> AR[data/archive/derivatives/*.jsonl.gz]
  IV[fetch-intervals, daily] --> V
  IV --> IT[data/intervals/latest.json]
  AR --> F[npm run findings]
  IT --> F
  F --> FJ[data/findings/findings.json]
  F --> RM[README block]
  AR --> D[build-derived: catalog, 72h series]
  subgraph Vercel [Next.js on Vercel]
    P["/ calculator"]
    FP["/findings"]
    RP["/receipts"]
  end
  P -->|live, 60s cache, server-side key| CMC
  D --> P
  IT --> P
  FJ --> FP
  RP -->|/v1/key/info| CMC
```

**Stack:** Next.js 15 (App Router, server components), TypeScript, Vitest, GitHub Actions, Vercel. No database: the archive is files in the repo.

**Setup**

```bash
npm ci
cp .env.example .env.local        # put your key in CMC_API_KEY (never commit it)
npm run dev                       # http://localhost:3000
npm test                          # unit tests
npm run findings                  # recompute data/findings/ and the README table from the archive
npm run archive:derivatives       # one archive snapshot (57 credits)
npm run intervals                 # refresh funding intervals from venue APIs
npx tsx scripts/bill.ts SOL long 1000 168   # a bill from the latest snapshot, no API call
```

| Variable | Where | Purpose |
| --- | --- | --- |
| `CMC_API_KEY` | Vercel env, GitHub Actions secret, `.env.local` | CoinMarketCap Pro API key; read server-side only |

**Project structure**

```
app/            page.tsx (calculator), findings/, receipts/, api/raw/[id] (raw JSON for a receipt)
lib/            cmc.ts (client + receipts), cost.ts (bill), live.ts (cached live calls), resolve.ts (coin lookup),
                intervals.ts, venues.ts, markets.ts, venuePairs.ts, archive.ts, findings.ts, context.ts
scripts/        archive-derivatives.ts, fetch-intervals.ts, findings.ts, build-derived.ts, bill.ts
data/           archive/ (hourly CMC snapshots), intervals/, findings/, validation/, probe-derivatives/
tests/          Vitest suites for every lib module
```

**Tests and CI:** `npm test` covers the cost math, ranking and exclusions, coin resolution, pagination, interval parsing, the settlement replay and the README block. [CI](.github/workflows/ci.yml) runs typecheck, tests and build on every push.

## Limits

- The calculator assumes today's funding rate holds; real funding moves every interval. The sparklines and `/findings` show how much it moved.
- Base taker fees only. VIP tiers, rebates, spread and slippage aren't included; enter your own fee, or follow each venue's fee-schedule link.
- Ten venues are ranked; CMC lists many more, which are shown unranked rather than guessed.
- Binance and Bybit block our servers' region, so their 8h interval is assumed only where every other venue agrees the coin settles every 8h.
- The archive began on 2026-12-04, so findings cover days, not months. The dollar gaps are per $1,000; they scale with size and hold time.
- Not financial advice.

## AI-tool usage

Built with Claude Code (Anthropic) as a pair programmer: code, tests, the archive pipeline and this README were written in that session under the author's direction and review. Every data point comes from real CoinMarketCap API calls or the venues' public APIs; nothing is mocked or invented, and failures are shown as failures.

## Builder

**Ahmard** · X [@ahmardchain](https://x.com/ahmardchain) · Telegram [@ahmardchain](https://t.me/ahmardchain) · GitHub [@ahmardchain](https://github.com/ahmardchain)

License: [MIT](LICENSE)
