import { describe, expect, it } from "vitest";
import { filterCoins, withNames, type ListedCoin } from "../lib/coinList";

const base = [
  { id: 1, symbol: "BTC" },
  { id: 5426, symbol: "SOL" },
  { id: 11419, symbol: "GRAM" },
  { id: 74, symbol: "DOGE" },
  { id: 23095, symbol: "BONK" },
];

const names = new Map<number, string>([
  [1, "Bitcoin"],
  [5426, "Solana"],
  [11419, "Toncoin"],
  [74, "Dogecoin"],
]);

function list(): ListedCoin[] {
  return withNames(base, names);
}

describe("withNames", () => {
  it("labels GRAM as TON and keeps the CMC name", () => {
    const ton = list().find((c) => c.id === 11419)!;
    expect(ton).toMatchObject({ symbol: "GRAM", label: "TON", name: "Toncoin" });
  });

  it("falls back to the label when the map has no name", () => {
    const bonk = list().find((c) => c.id === 23095)!;
    expect(bonk).toMatchObject({ symbol: "BONK", label: "BONK", name: "BONK" });
  });

  it("keeps every catalog coin when the map is empty", () => {
    const coins = withNames(base, new Map());
    expect(coins).toHaveLength(base.length);
    expect(coins.map((c) => c.name)).toEqual(["BTC", "SOL", "TON", "DOGE", "BONK"]);
  });
});

describe("filterCoins", () => {
  const coins = list();

  it("returns the full list, in catalog order, for an empty query", () => {
    expect(filterCoins(coins, "  ").map((c) => c.id)).toEqual(base.map((c) => c.id));
  });

  it("matches a symbol and a name, case-insensitively", () => {
    expect(filterCoins(coins, "sol").map((c) => c.label)).toEqual(["SOL"]);
    expect(filterCoins(coins, "SOLANA").map((c) => c.label)).toEqual(["SOL"]);
    expect(filterCoins(coins, "doge").map((c) => c.label)).toEqual(["DOGE"]);
  });

  it("matches TON by its label and by Toncoin", () => {
    expect(filterCoins(coins, "ton").map((c) => c.label)).toEqual(["TON"]);
    expect(filterCoins(coins, "toncoin").map((c) => c.label)).toEqual(["TON"]);
  });

  it("ranks an exact symbol ahead of a name that merely contains the letters", () => {
    const extra = withNames(
      [...base, { id: 99, symbol: "SOLX" }],
      new Map([...names, [99, "Solana Classic"]]),
    );
    expect(filterCoins(extra, "sol").map((c) => c.label)).toEqual(["SOL", "SOLX"]);
    expect(filterCoins(extra, "solana").map((c) => c.label)).toEqual(["SOL", "SOLX"]);
  });

  it("returns nothing when nothing matches", () => {
    expect(filterCoins(coins, "notacoin")).toEqual([]);
  });
});
