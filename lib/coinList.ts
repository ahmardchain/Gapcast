/**
 * The calculator's coin list: every coin the archive has a perp for, with a display
 * label and a name when CoinMarketCap's map has one. Filtering is pure so the combobox
 * and the tests share it.
 */
export interface ListedCoin {
  id: number;
  /** CMC symbol, e.g. GRAM */
  symbol: string;
  /** What we show and submit, e.g. TON for GRAM */
  label: string;
  /** CMC name, or the label when the map did not answer */
  name: string;
}

const LABELS: Record<number, string> = { 11419: "TON" };

export function coinLabel(id: number, symbol: string): string {
  return LABELS[id] ?? (symbol === "GRAM" ? "TON" : symbol);
}

/** Attach names from the CMC map. Coins the map does not mention keep their symbol as the name. */
export function withNames(coins: { id: number; symbol: string }[], names: ReadonlyMap<number, string>): ListedCoin[] {
  return coins.map((c) => {
    const label = coinLabel(c.id, c.symbol);
    const name = names.get(c.id)?.trim() || label;
    return { id: c.id, symbol: c.symbol, label, name };
  });
}

/**
 * Empty query keeps the catalog order (open interest). A typed query matches the label,
 * the raw symbol, or the name: exact, then prefix, then substring.
 */
export function filterCoins(coins: ListedCoin[], query: string): ListedCoin[] {
  const q = query.trim().toLowerCase();
  if (!q) return coins;
  const scored: { coin: ListedCoin; score: number }[] = [];
  for (const coin of coins) {
    const label = coin.label.toLowerCase();
    const symbol = coin.symbol.toLowerCase();
    const name = coin.name.toLowerCase();
    let score = 4;
    if (label === q || symbol === q || name === q) score = 0;
    else if (label.startsWith(q) || symbol.startsWith(q)) score = 1;
    else if (name.startsWith(q)) score = 2;
    else if (label.includes(q) || symbol.includes(q) || name.includes(q)) score = 3;
    else continue;
    scored.push({ coin, score });
  }
  scored.sort((a, b) => a.score - b.score || a.coin.label.localeCompare(b.coin.label) || a.coin.id - b.coin.id);
  return scored.map((s) => s.coin);
}
