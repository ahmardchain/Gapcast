# DoraHacks BUIDL text: Gapcast

> Paste-ready. The findings bullets are regenerated from data/findings/findings.json by `npm run findings`, so they always match the README and /findings.

**Name:** Gapcast

**Tagline:** See the bill before you open the trade.

**Track:** Markets and Trading Tools

**Links**
- Live app: https://gapcast.vercel.app
- GitHub: https://github.com/ahmardchain/Gapcast
- Demo video: https://youtu.be/Xy6Ap5ajSqQ
- Findings: https://gapcast.vercel.app/findings · Receipts: https://gapcast.vercel.app/receipts

---

## The problem

Perp traders pick an exchange by its trading fee, but the fee is paid once. Funding is charged every 1, 4 or 8 hours for as long as the position is open, and it differs by venue: one exchange charges longs while another pays them. No screen shows the total bill for your size and hold time across venues before you trade, CoinMarketCap keeps no funding history, and it doesn't say how often each contract charges. Traders overpay without ever seeing it.

## What it found

CoinMarketCap shows each venue's current funding rate but keeps no history, so Gapcast records every perpetual on ten major exchanges every hour (about 6,700 contracts, each response stored with its CMC receipt) and replays what each venue actually charged at each funding settlement.

<!-- submission-findings:start -->
- **Same position, different bill.** Same $1,000 BTC short, same 43 hours: HTX charged 8× what MEXC did, a funding gap worth ~23% a year (annualised from 6 HTX and 6 MEXC settlements). HTX $2.18, MEXC $0.26: $1.92 more on $1,000. At 10× leverage (an example), that gap is 1.9% of the $100 margin. Both are liquid venues; $1.12 of the gap is funding charged at 6 real settlements.
- **Does the cheapest venue stay cheapest?** Sometimes: HTX was the cheapest place to hold a BTC long 40 of 45 hours, but for a BTC short the cheapest venue changed 19 times.
- **Problems in CMC's own data, offered as feedback:** 49 of 120 derivatives exchanges report fees as 0/0; 7 markets are mapped to the wrong coin (gate DOGE/USDT, about $121M open interest, sits under id 32778 instead of 74); 23 of 8,786 perp markets have no funding rate; and CMC doesn't report funding intervals, though 43% of contracts aren't on 8 hours.

_Archive: 56 hourly snapshots, 2026-12-04 22:53 UTC → 2026-12-09 08:00 UTC._
<!-- submission-findings:end -->

Every number has a file behind it in `data/findings/`, and `npm run findings` recomputes them from the archive.

## What it does

Type any coin (ticker or name, resolved through CMC's coin map), a side, a size and a hold time. Gapcast calls CMC live and prices the position on every venue: taker fees in and out plus funding over the hold, using each contract's real funding interval (read from the venue's own API). Venues are ranked cheapest first, with a 72-hour funding sparkline from our archive, a link to each venue's fee schedule and a crowded-side warning from liquidations. Venues that can't be priced honestly (0/0 fees, unknown interval, stale data) are listed with the reason instead of guessed.

Every number links to its receipt: endpoint, params, time, credits and a SHA-256 of the response, with the raw JSON one click away. Failed calls are shown as failures.

## How it uses the CoinMarketCap API (11 endpoints)

| Endpoint | Why |
| --- | --- |
| `/v5/cryptocurrency/derivatives/market-pairs/list/latest` | every perp for a coin: funding, OI, volume (live + archive) |
| `/v5/exchange/derivatives/market-pairs/list/latest` | every perp on a venue, paged (archive, ~6,700 contracts/hour) |
| `/v5/exchange/derivatives/list` | exchange fees and OI |
| `/v5/derivatives/liquidations/cryptocurrency/list/latest` | crowded-side warning per coin |
| `/v5/derivatives/liquidations/quotes/latest` | market-wide liquidations for context |
| `/v5/derivatives/liquidations/exchange/list/latest` | liquidations by venue (archive) |
| `/v1/cryptocurrency/map` | resolve any typed coin |
| `/v2/cryptocurrency/quotes/latest` | spot price in the header |
| `/v2/cryptocurrency/info` | coin logo |
| `/v1/exchange/info` | venue logos and fee-schedule links |
| `/v1/key/info` | live credit usage on /receipts |

<!-- budget:start -->The hourly archive costs 57 credits a run (summed from its receipts), about 41,600 a month: 9.3% of the 450,000-credit plan.<!-- budget:end -->

## How it's built

Next.js 15 on Vercel (server-side calls, key never reaches the browser), TypeScript, Vitest unit tests, GitHub Actions for CI and the hourly archive. No database: the archive is gzip JSONL committed to the repo. Built with Claude Code as a pair programmer under the author's direction.

## Builder

Ahmard: X / Telegram / GitHub @ahmardchain
