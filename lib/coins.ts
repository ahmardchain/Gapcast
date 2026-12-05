/** Coins Gapcast covers (same list the hourly archiver records). id = CMC crypto id. */
export interface Coin {
  slug: string;
  id: number;
  symbol: string; // as CMC returns it
  label: string; // as shown to people
}

export const COINS: Coin[] = [
  { slug: "bitcoin", id: 1, symbol: "BTC", label: "BTC" },
  { slug: "ethereum", id: 1027, symbol: "ETH", label: "ETH" },
  { slug: "solana", id: 5426, symbol: "SOL", label: "SOL" },
  { slug: "xrp", id: 52, symbol: "XRP", label: "XRP" },
  { slug: "bnb", id: 1839, symbol: "BNB", label: "BNB" },
  { slug: "dogecoin", id: 74, symbol: "DOGE", label: "DOGE" },
  { slug: "cardano", id: 2010, symbol: "ADA", label: "ADA" },
  { slug: "tron", id: 1958, symbol: "TRX", label: "TRX" },
  { slug: "chainlink", id: 1975, symbol: "LINK", label: "LINK" },
  { slug: "avalanche", id: 5805, symbol: "AVAX", label: "AVAX" },
  { slug: "sui", id: 20947, symbol: "SUI", label: "SUI" },
  { slug: "litecoin", id: 2, symbol: "LTC", label: "LTC" },
  { slug: "toncoin", id: 11419, symbol: "GRAM", label: "TON" },
  { slug: "polkadot-new", id: 6636, symbol: "DOT", label: "DOT" },
  { slug: "hyperliquid", id: 32196, symbol: "HYPE", label: "HYPE" },
  { slug: "bitcoin-cash", id: 1831, symbol: "BCH", label: "BCH" },
  { slug: "near-protocol", id: 6535, symbol: "NEAR", label: "NEAR" },
  { slug: "aptos", id: 21794, symbol: "APT", label: "APT" },
  { slug: "stellar", id: 512, symbol: "XLM", label: "XLM" },
  { slug: "pepe", id: 24478, symbol: "PEPE", label: "PEPE" },
];

export function findCoin(q: string | undefined | null): Coin | undefined {
  if (!q) return undefined;
  const u = q.toUpperCase();
  return COINS.find((c) => c.label === u || c.symbol === u || c.slug === q.toLowerCase());
}
