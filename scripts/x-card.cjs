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

// Same look as the site: charcoal paper, Big Shoulders display, Geist text, mint/pink.
const FONTS = "https://fonts.googleapis.com/css2?family=Big+Shoulders:opsz,wght@10..72,100..900&family=Geist:wght@100..900&family=Geist+Mono:wght@400;500&display=block";
const card = (W, H) => {
  const k = W / 1600;
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${FONTS}"><style>
*{box-sizing:border-box;margin:0}
:root{--paper:#0e0f11;--surface:#16181c;--ink:#f4f4f2;--muted:#9a9b9e;--rule:#3a3c40;--up:#67ff9a;--down:#ff7d95}
html{font-size:${k}px}
body{width:${W}px;height:${H}px;background:var(--paper);color:var(--ink);font-family:Geist,sans-serif;font-variant-numeric:tabular-nums;display:flex;flex-direction:column;padding:0 96rem}
.mast{display:flex;align-items:center;gap:22rem;padding:52rem 0 26rem;border-bottom:3rem solid var(--ink)}
.mast svg{width:64rem;height:64rem}
.word{font-family:"Big Shoulders";font-weight:800;font-variation-settings:"opsz" 72;font-size:64rem;line-height:1;letter-spacing:-.5rem}
.tag{margin-left:auto;font-size:24rem;color:var(--muted)}
.eyebrow{margin-top:50rem;font-size:21rem;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
h1{font-family:"Big Shoulders";font-weight:800;font-variation-settings:"opsz" 72;font-size:96rem;line-height:.95;letter-spacing:-1rem;margin-top:14rem}
h1 em{font-style:normal;color:var(--down)}
.sub{font-size:29rem;color:var(--muted);margin-top:22rem;max-width:1250rem;line-height:1.35}.sub b{color:var(--ink);font-weight:500}
.bars{margin-top:40rem;border-top:1rem solid var(--rule)}
.row{display:grid;grid-template-columns:200rem 1fr 190rem;align-items:center;gap:28rem;padding:18rem 0;border-bottom:1rem solid var(--rule);font-size:34rem;font-weight:600}
.track{height:46rem;background:var(--surface)}
.fill{height:100%}
.v{text-align:right;font-family:"Geist Mono";font-weight:500}
.foot{margin-top:auto;padding:24rem 0 44rem;border-top:1rem solid var(--ink);display:flex;justify-content:space-between;align-items:flex-end;font-size:22rem;color:var(--muted);line-height:1.5}
.foot b{color:var(--ink);font-weight:500}.url{font-family:"Geist Mono";font-size:28rem;color:var(--up)}
</style></head><body>
<div class="mast">${logo}<div class="word">Gapcast</div><div class="tag">Holding costs for perpetual futures, priced before you open the trade.</div></div>
<div class="eyebrow">From the hourly archive · ${day(h.from)} → ${day(h.to)} UTC</div>
<h1>Same $${h.sizeUsd.toLocaleString("en-US")} ${coin} ${h.side}, same ${hours} hours: ${claim}.</h1>
<div class="sub">A funding gap worth <b>~${annual} a year</b>, replayed from ${fr.settlements.priciest + fr.settlements.cheapest} real settlements. Both venues liquid. Fees are paid once; <b>funding is charged every 1–8 hours while you hold.</b></div>
<div class="bars">
 <div class="row"><div>${h.priciest.name}</div><div class="track"><div class="fill" style="width:${bar(h.priciest.total)}%;background:var(--down)"></div></div><div class="v">${usd(h.priciest.total)}</div></div>
 <div class="row"><div>${h.cheapest.name}</div><div class="track"><div class="fill" style="width:${bar(h.cheapest.total)}%;background:var(--up)"></div></div><div class="v">${usd(h.cheapest.total)}</div></div>
</div>
<div class="foot"><div>Every perp on 10 exchanges, archived hourly from the <b>CoinMarketCap API</b><br>Numbers: data/findings/findings.json</div><div class="url">gapcast.vercel.app</div></div>
</body></html>`;
};

// x-card.png: 1600×900, the size X shows uncropped. cover.png: 1920×1080 for the BUIDL page.
// logo-512.png: the logo as a square PNG for listings that don't take SVG.
(async () => {
  const br = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  const dir = path.join(root, "docs/social");
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, W, H] of [["x-card.png", 1600, 900], ["cover.png", 1920, 1080]]) {
    const p = await br.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await p.setContent(card(W, H), { waitUntil: "networkidle" });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(dir, file) });
    console.log("docs/social/" + file);
  }
  const p = await br.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
  await p.setContent(`<body style="margin:0;background:transparent">${logo.replace('width="96" height="96"', 'width="512" height="512"')}</body>`);
  await p.screenshot({ path: path.join(dir, "logo-512.png"), omitBackground: true, clip: { x: 0, y: 0, width: 512, height: 512 } });
  console.log("docs/social/logo-512.png");
  await br.close();
})();
