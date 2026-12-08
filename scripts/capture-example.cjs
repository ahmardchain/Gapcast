// Usage: start the app (npm run build && npm start), then: node scripts/capture-example.cjs [base-url]
// Retake calculator-desktop.png and save, from the same page load, the CMC receipts and the
// unrounded inputs behind the README worked example (cheapest and most expensive rows).
// Then run npm run findings to re-render the example block.
const { chromium } = require("playwright");
const fs = require("fs");
const B = process.argv[2] || "http://localhost:3000";
const OUT = require("path").join(process.cwd(), "docs", "screenshots") + "/";
(async () => {
  const br = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY || process.env.https_proxy, bypass: "localhost,127.0.0.1" } });
  const d = await br.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  await d.goto(B + "/?coin=SOL&side=long&size=1000&days=7", { waitUntil: "networkidle" });
  await d.screenshot({ path: OUT + "calculator-desktop.png" });
  const page = await d.evaluate(() => {
    const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : null);
    const rows = [...document.querySelectorAll("table.bill tbody tr")].map((r) => {
      const venue = r.querySelector("td.venue");
      const own = [...venue.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
      const cell = (l) => txt(r.querySelector(`td[data-l="${l}"]`));
      return {
        name: own.replace(/^\s*\d+\.\s*/, "").trim(), pair: txt(venue.querySelector("small")).split(" · ")[0],
        shown: { rate: cell("Rate"), fees: cell("Fees"), funding: cell("Funding"), total: cell("Total") },
        rateHref: r.querySelector('td[data-l="Rate"] a')?.getAttribute("href"), feeHref: r.querySelector('td[data-l="Fees"] a')?.getAttribute("href"),
      };
    });
    const h1 = document.querySelector("h1#verdict");
    return { verdict: txt(h1), sub: txt(h1?.nextElementSibling), rows };
  });
  const raw = async (anchor) => {
    const href = await d.getAttribute(`${anchor} a[href^="/api/raw/"]`, "href");
    return (await (await fetch(B + href)).json());
  };
  const pairs = await raw(page.rows[0].rateHref);
  const exch = await raw(page.rows[0].feeHref);
  const leg = (row) => {
    const { name, pair, shown } = row;
    const ex = pairs.response.data.market_pairs.find((p) => p.exchange.exchange_name === name && p.market_pair_symbol === pair);
    const fee = (exch.response.data.exchanges || []).find((e) => e.exchange_name === name);
    return {
      name, slug: ex.exchange.exchange_slug, pair,
      funding_rate: ex.exchange_reported_quotes[0].funding_rate,
      rate_last_updated: ex.exchange_reported_quotes[0].last_updated,
      interval_h: Number(shown.rate.match(/\/ ?(\d+(?:\.\d+)?)h/)[1]),
      taker_fee_pct: fee.quotes[0].taker_fees,
      shown,
    };
  };
  const out = {
    note: "Inputs behind the README worked example, from the same page load as calculator-desktop.png. funding_rate and taker_fee_pct are CMC's values from the receipts below; shown = what the page displayed.",
    taken_at: new Date().toISOString(),
    url: "/?coin=SOL&side=long&size=1000&days=7",
    position: { coin: "SOL", side: "long", size_usd: 1000, hold_hours: 168 },
    verdict: page.verdict,
    cheapest: leg(page.rows[0]),
    priciest: leg(page.rows.at(-1)),
    receipts: { pairs: { ...pairs.receipt, response_sha256: pairs.response_sha256 }, exchanges: { ...exch.receipt, response_sha256: exch.response_sha256 } },
  };
  fs.writeFileSync(OUT + "calculator-desktop.json", JSON.stringify(out, null, 1) + "\n");
  console.log(JSON.stringify(out, null, 1));
  await br.close();
})();
