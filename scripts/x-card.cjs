// Renders docs/social/x-card.png (1600×900, the size X shows uncropped) from
// data/findings/findings.json, so the image always matches the README headline.
//
//   npm run findings && node scripts/x-card.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const root = process.cwd();
const f = JSON.parse(fs.readFileSync(path.join(root, "data/findings/findings.json"), "utf8"));
const h = f.headline;
if (!h?.framing || !h.cheapest || !h.priciest) throw new Error("findings.json has no headline gap");
const LABEL = { GRAM: "TON" };
const coin = LABEL[h.coin] ?? h.coin;
const usd = (x) => (x < 0 ? "−$" : "$") + Math.abs(x).toFixed(2);
const hours = Math.round(h.days * 24);
const fr = h.framing;
const times = fr.ratio == null ? null : fr.ratio >= 3 ? `${Math.round(fr.ratio)}×` : `${fr.ratio.toFixed(1)}×`;
const annual = Math.abs(fr.fundingGapAnnualPct) >= 10 ? `${Math.round(fr.fundingGapAnnualPct)}%` : `${fr.fundingGapAnnualPct.toFixed(1)}%`;
const day = (s) => s.slice(0, 10);
const logo = fs.readFileSync(path.join(root, "docs/logo.svg"), "utf8");
const max = Math.max(h.priciest.total, h.cheapest.total, 0.01);
const bar = (x) => Math.max(2, (Math.max(x, 0) / max) * 100);
const claim = times ? `${h.priciest.name} charged <em>${times}</em> what ${h.cheapest.name} did` : `${h.priciest.name} cost <em>${usd(h.gap)}</em> more than ${h.cheapest.name}`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1600px;height:900px;background:#0b0d10;color:#e8ebef;font-family:Inter,system-ui,sans-serif;padding:80px 96px;display:flex;flex-direction:column}
.top{display:flex;align-items:center;gap:20px;font-size:34px;font-weight:700;letter-spacing:-.5px}
.top svg{width:64px;height:64px}.top span{color:#f5b83d}
.top .tag{margin-left:auto;font-size:24px;font-weight:500;color:#8b95a1}
h1{font-size:62px;line-height:1.08;letter-spacing:-1.5px;margin-top:64px;font-weight:800}
h1 em{font-style:normal;color:#f5b83d}
.sub{font-size:30px;color:#a7b0ba;margin-top:18px}
.bars{margin-top:56px;display:flex;flex-direction:column;gap:22px}
.row{display:grid;grid-template-columns:170px 1fr 170px;align-items:center;gap:24px;font-size:36px;font-weight:700}
.track{height:54px;background:#151a20;border-radius:10px;overflow:hidden}
.fill{height:100%;border-radius:10px}
.v{text-align:right;font-variant-numeric:tabular-nums}
.foot{margin-top:auto;display:flex;justify-content:space-between;font-size:24px;color:#8b95a1}
.foot b{color:#e8ebef;font-weight:600}
.foot{align-items:flex-end;line-height:1.45}.url{font-size:30px}
.why{margin-top:48px;font-size:30px;color:#a7b0ba}.why b{color:#e8ebef;font-weight:600}
</style></head><body>
<div class="top">${logo}<div>gap<span>cast</span></div><div class="tag">See the bill before you open the trade</div></div>
<h1>Same $${h.sizeUsd.toLocaleString("en-US")} ${coin} ${h.side}. Same ${hours} hours.<br>${claim}.</h1>
<div class="sub">Funding gap worth ~${annual} a year, replayed from ${fr.settlements.priciest + fr.settlements.cheapest} real settlements. Both venues liquid.</div>
<div class="bars">
 <div class="row"><div>${h.priciest.name}</div><div class="track"><div class="fill" style="width:${bar(h.priciest.total)}%;background:#ff6b5e"></div></div><div class="v">${usd(h.priciest.total)}</div></div>
 <div class="row"><div>${h.cheapest.name}</div><div class="track"><div class="fill" style="width:${bar(h.cheapest.total)}%;background:#3fcf8e"></div></div><div class="v">${usd(h.cheapest.total)}</div></div>
</div>
<div class="why">Fees are paid once. <b>Funding is charged every 1–8 hours while you hold</b>, and no screen shows that bill before you trade.</div>
<div class="foot"><div>Every perp on 10 exchanges, archived hourly from the <b>CoinMarketCap API</b><br>Window ${day(h.from)} → ${day(h.to)} UTC · data/findings/findings.json</div><div class="url"><b>gapcast.vercel.app</b></div></div>
</body></html>`;

(async () => {
  const br = await chromium.launch();
  const p = await br.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  await p.setContent(html, { waitUntil: "load" });
  const out = path.join(root, "docs/social/x-card.png");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await p.screenshot({ path: out });
  await br.close();
  console.log(out.replace(root + "/", ""));
})();
