# Demo script (2–3 minutes)

Record at 1280×800 or larger, browser zoom 110%. Have three tabs ready: the calculator, `/findings` and `/receipts`. Speak slowly; each block is about 20–30 seconds.

**1. The problem (0:00–0:15)**
> "Traders compare trading fees, but fees are paid once. Funding is charged every one, four or eight hours for as long as you hold, and it differs by venue: one exchange charges longs while another pays them."

**2. The finding (0:15–0:40), on `/findings`**
> "CoinMarketCap shows each exchange's funding rate right now, but not yesterday's. So for the last few days I recorded every perpetual on ten exchanges, every hour, and replayed what each one actually charged.
> Same $1,000 BTC short, same 43 hours: $2.18 on HTX, 26 cents on MEXC. Both liquid. That's the gap nobody shows you before you open a trade."
*(Point at the headline box, then the six-row table. Read the numbers from the page on recording day.)*

**3. The calculator (0:45–1:30), on `/?coin=SOL&side=long&size=1000&days=7`**
> "So here's the bill before you trade. $1,000 SOL long, 7 days. Gapcast calls CoinMarketCap live and prices it on every venue: fees in and out plus funding over the hold."
*(Point at the verdict line, then the ranked rows.)*
> "Ranked cheapest first. Each row has the venue's real funding interval, which CMC doesn't report, so I read it from each exchange's own API. The sparkline is 72 hours of our archive. And there's a link to the venue's fee schedule if you pay a VIP rate."
*(Type `wif` in the coin box, press Show the bill.)*
> "Any coin works: it's resolved through CMC's coin map and priced live."
*(Scroll to "Not ranked".)*
> "Venues it can't price honestly, like fees reported as zero, are listed with the reason, not guessed."

**4. Receipts (1:30–1:55)**
*(Click an underlined funding rate; it jumps to the receipt. Click View raw JSON.)*
> "Every number links to the CoinMarketCap request behind it: endpoint, params, time, credits and a hash of the response. Here's the raw JSON."
*(Switch to `/receipts`.)*
> "Every call, and live credit usage. The hourly archive costs 57 credits a run, under 10% of the monthly plan."

**5. CMC data issues (1:55–2:20), back on `/findings`, section 4**
> "Building this surfaced problems in CMC's own data, which I'm sharing as feedback: 49 of 120 derivatives exchanges report fees as zero; Gate's DOGE perp, over 100 million dollars of open interest, is mapped to the wrong coin; and no funding intervals, though 43% of contracts aren't on eight hours. Each has the evidence linked."

**6. Close (2:20–2:35)**
> "Eleven CoinMarketCap endpoints, an archive CMC doesn't have, and a receipt for every number. Gapcast: see the bill before you open the trade."
