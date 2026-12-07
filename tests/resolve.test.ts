import { describe, expect, it } from "vitest";
import { normalizeQuery, resolveCoin, type MapRow } from "../lib/resolve";

// Rows as /v1/cryptocurrency/map returns them (trimmed); WIF really matches several coins.
const ROWS: MapRow[] = [
  { id: 28752, name: "dogwifhat", symbol: "WIF", slug: "dogwifhat", rank: 133 },
  { id: 90001, name: "WIF Token", symbol: "WIF", slug: "wif-token", rank: 4100 },
  { id: 90002, name: "Wiffle", symbol: "WIF", slug: "wiffle", rank: 90 },
  { id: 30171, name: "Ethena", symbol: "ENA", slug: "ethena", rank: 60 },
  { id: 11419, name: "Toncoin", symbol: "GRAM", slug: "toncoin", rank: 20 },
  { id: 90003, name: "TON Fork", symbol: "TON", slug: "ton-fork", rank: 3000 },
  { id: 1, name: "Bitcoin", symbol: "BTC", slug: "bitcoin", rank: 1 },
  { id: 90004, name: "Bitcoin Cat", symbol: "BTCAT", slug: "bitcoin-cat", rank: 5000 },
  { id: 90005, name: "Old Coin", symbol: "OLD", slug: "old-coin", rank: null, is_active: 0 },
];
const PERPS = new Set([28752, 30171, 11419, 1]);

describe("resolveCoin", () => {
  it("shared symbol: the coin with perps wins over a better-ranked one without", () => expect(resolveCoin("wif", ROWS, PERPS)?.slug).toBe("dogwifhat"));
  it("shared symbol without perp info: best CMC rank wins", () => expect(resolveCoin("WIF", ROWS, new Set())?.slug).toBe("wiffle"));
  it("by name and by slug", () => {
    expect(resolveCoin("dogwifhat", ROWS, PERPS)?.id).toBe(28752);
    expect(resolveCoin("Ethena", ROWS, PERPS)?.symbol).toBe("ENA");
    expect(resolveCoin("ethena", ROWS, PERPS)?.symbol).toBe("ENA");
  });
  it("TON means Toncoin (CMC symbol GRAM), not another coin called TON", () => expect(resolveCoin("TON", ROWS, PERPS)?.slug).toBe("toncoin"));
  it("symbol beats name prefix", () => expect(resolveCoin("btc", ROWS, PERPS)?.id).toBe(1));
  it("name prefix as last resort (3+ letters)", () => {
    expect(resolveCoin("bitcoin c", ROWS, PERPS)?.slug).toBe("bitcoin-cat");
    expect(resolveCoin("et", ROWS, PERPS)).toBeNull();
  });
  it("pair-style input", () => {
    expect(resolveCoin("ENA/USDT", ROWS, PERPS)?.symbol).toBe("ENA");
    expect(resolveCoin("$wif", ROWS, PERPS)?.slug).toBe("dogwifhat");
  });
  it("inactive coins and nonsense return null", () => {
    expect(resolveCoin("OLD", ROWS, PERPS)).toBeNull();
    expect(resolveCoin("zzzzqqq", ROWS, PERPS)).toBeNull();
    expect(resolveCoin("", ROWS, PERPS)).toBeNull();
    expect(resolveCoin(undefined, ROWS, PERPS)).toBeNull();
  });
});

describe("normalizeQuery", () => {
  it.each([
    ["  sol ", "sol"],
    ["SOL/USDT", "SOL"],
    ["ENA-PERP", "ENA"],
    ["$WIF", "WIF"],
    ["dogwifhat", "dogwifhat"],
    ["SOLUSDT", "SOL"],
    ["usdc", "usdc"],
    ["BUSD", "BUSD"],
    ["USDT", "USDT"],
  ])("%s -> %s", (a, b) => expect(normalizeQuery(a)).toBe(b));
});
