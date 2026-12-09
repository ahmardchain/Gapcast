# X post

CoinMarketCap's X handle: **@CoinMarketCap** (linked from coinmarketcap.com). Numbers below match `data/findings/findings.json` (headline window 2026-12-05 07:54 → 2026-12-07 02:26 UTC; data-problem counts from the 2026-12-08 04:08 UTC snapshot). After the Dec 9 rerun, re-render the image with `npm run findings && node scripts/x-card.cjs` and update the numbers from the README headline.

**Short version (recommended): one post, attach `docs/social/x-card.png`, reply with the video.**

```
Same $1,000 BTC short. Same 43 hours.

HTX: $2.18
MEXC: $0.26

Gapcast shows the real bill on every exchange before you trade, via @CoinMarketCap.

gapcast.vercel.app
Markets and Trading Tools track #BuildwithCMC
```

**Long post (X Premium, one post): attach `docs/social/x-card.png`, and the video in a reply.**

```
Perp traders pick an exchange by its trading fee.

But the fee is paid once. Funding is charged every 1, 4 or 8 hours for as long as you hold, and it differs by venue: one exchange charges longs while another pays them.

So I measured it.

Same $1,000 BTC short, same 43 hours:
• HTX: $2.18
• MEXC: $0.26

HTX charged 8× what MEXC did, a funding gap worth ~23% a year, replayed from 12 real settlements. Both venues liquid.

How: @CoinMarketCap shows each venue's funding rate right now, but keeps no history. So every hour I archive every perp on 10 major exchanges through the CMC API (~6,700 contracts), then replay what each venue actually charged at each funding settlement.

That became Gapcast, a calculator that shows the bill before you trade:
• type any coin, side, size and hold time
• fees in and out + funding over the hold, on every venue, ranked cheapest first
• each contract's real funding interval, read from the exchange itself (CMC doesn't report it, and 43% of contracts aren't on 8h)
• a 72h funding sparkline from the archive
• venues it can't price honestly are listed with the reason, never guessed

Building it surfaced problems in CMC's own data, shared as feedback:
• 49 of 120 derivatives exchanges report 0/0 fees
• 7 markets mapped to the wrong coin
• no funding interval anywhere

Every number on the site links to its receipt: the CMC endpoint, params, time, credits and a hash of the response, with the raw JSON one click away. 11 endpoints, and the hourly archive costs 57 credits a run.

Try it: gapcast.vercel.app
Code: github.com/ahmardchain/Gapcast

Built for the @CoinMarketCap API hackathon, Markets and Trading Tools track #BuildwithCMC
```

**Thread version: post as a thread. Tweet 1 carries the image.**

---

**1/** (attach `docs/social/x-card.png`)

```
Perp traders pick an exchange by its fee. But the fee is paid once; funding is charged every 1–8h you hold.

Same $1,000 BTC short, same 43 hours:
HTX: $2.18
MEXC: $0.26

8× the bill. Both liquid.

Gapcast shows it before you trade, via @CoinMarketCap:
gapcast.vercel.app
```

**2/**

```
How: every hour I archive every perp on 10 exchanges through the CoinMarketCap API (~6,700 contracts), then replay what each venue actually charged at each funding settlement.

CMC shows today's funding rate but keeps no history. So I built one.
```

**3/** (attach `docs/screenshots/calculator-desktop.png`)

```
The calculator: type any coin, side, size and hold time. Fees + funding on every major venue, ranked cheapest first.

Each row uses the contract's real funding interval, read from the exchange itself. CMC doesn't report it, and 43% of contracts aren't on 8h.
```

**4/** (attach `docs/screenshots/findings-desktop.png`)

```
Building it surfaced problems in CMC's own data, shared as feedback:

• 49 of 120 derivatives exchanges report 0/0 fees
• 7 markets mapped to the wrong coin
• no funding interval anywhere

Every number on the site links to the CMC request behind it.
```

**5/** (attach `gapcast-demo.mp4` as a native video; 2:01 fits X's 2:20 limit)

```
Demo (2 min) ↓ https://youtu.be/Xy6Ap5ajSqQ
Code: github.com/ahmardchain/Gapcast

Built for the @CoinMarketCap API hackathon, Markets and Trading Tools track #BuildwithCMC
```

---

**Single-post version** (if you don't want a thread; attach `docs/social/x-card.png`)

```
Same $1,000 BTC short. Same 43 hours.

HTX: $2.18
MEXC: $0.26

Fees are paid once; funding is charged every 1–8h you hold. Gapcast prices the whole bill on every exchange before you trade, live from @CoinMarketCap.

gapcast.vercel.app #BuildwithCMC
```
