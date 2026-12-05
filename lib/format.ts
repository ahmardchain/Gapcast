export function usd(x: number | null | undefined, digits = 2): string {
  if (x == null || !Number.isFinite(x)) return "—";
  const s = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (x < 0 ? "−$" : "$") + s;
}

export function compactUsd(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "—";
  if (x >= 1e9) return `$${(x / 1e9).toFixed(1)}B`;
  if (x >= 1e6) return `$${(x / 1e6).toFixed(0)}M`;
  if (x >= 1e3) return `$${(x / 1e3).toFixed(0)}K`;
  return `$${x.toFixed(0)}`;
}

export function pct(rate: number | null | undefined, digits = 4): string {
  if (rate == null || !Number.isFinite(rate)) return "—";
  return `${(rate * 100).toFixed(digits)}%`;
}

export function age(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "age unknown";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${Math.round(minutes)} min old`;
  if (minutes < 48 * 60) return `${(minutes / 60).toFixed(1)} h old`;
  return `${Math.round(minutes / 1440)} days old`;
}

export function holdLabel(hours: number): string {
  if (hours % 24 === 0) return `${hours / 24} day${hours === 24 ? "" : "s"}`;
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${(hours / 24).toFixed(1)} days`;
}
