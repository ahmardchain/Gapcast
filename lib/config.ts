/** Every threshold Gapcast uses, in one place. Changing a number here changes verdicts everywhere. */
export const CONFIG = {
  /** A move smaller than this (fraction, 0.001 = 0.1%) counts as flat, not as a direction. */
  flatThreshold: 0.001,
  /** Fewer scored periods than this is always Noise. */
  minN: 15,
  /** Signal: skill at least this AND hit rate at least signalHitRate. */
  signalSkill: 0.2,
  signalHitRate: 0.6,
  /** Weak: skill above weakSkill AND hit rate at least weakHitRate. Otherwise Noise. */
  weakSkill: 0,
  weakHitRate: 0.5,
  /**
   * A close -> first-hour price ratio within this tolerance of a split ratio (2:1, 3:1, 1:2, ...)
   * is treated as a suspected split / reverse split and excluded, unless the corporate-actions
   * list already explains it. Large real moves (e.g. 3x leveraged ETFs) are NOT excluded.
   */
  splitRatioTolerance: 0.03,
  /** Confidence: tokenized 24h volume at the last off-hours point below this is "thin". */
  lowVolumeUsd: 250_000,
  /** Confidence: the off-hours price is "stale" if unchanged from the close for this many hours. */
  staleHours: 6,
} as const;

export type Config = { readonly [K in keyof typeof CONFIG]: number };
