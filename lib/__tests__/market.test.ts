import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assessChallenge,
  blendSeries,
  changePct,
  clockLabel,
  compactMoney,
  dayLabel,
  mccLabel,
  monogram,
  monogramColor,
  normalizeCloses,
  RANGE_PERIOD_LABEL,
  RANGES,
  resample,
  SERIES_POINTS,
  seriesFor,
  seriesTimes,
  sparklinePoints,
  timeLabel,
  tokenAmount,
  tokenMeta,
  txStatusMeta,
} from "../market";
import type { PendingChallenge } from "../types";

// assessChallenge drives the FurlPay Protect verdict shown on 3DS2 approval
// cards — the copy a user reads before approving or declining a real charge.
// Its decision table is small and MUST stay pinned.

type ChallengeOverrides = Omit<Partial<PendingChallenge>, "merchant"> & {
  merchant?: Partial<PendingChallenge["merchant"]>;
};

function challenge(over: ChallengeOverrides = {}): PendingChallenge {
  const { merchant, ...rest } = over;
  return {
    id: "ch_1",
    amountUsd: 42.5,
    currency: "usd",
    merchant: { name: "Blue Bottle", city: "Oakland", country: "US", mcc: "5814", ...merchant },
    cardId: "card_000004521",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    ...rest,
  };
}

describe("assessChallenge", () => {
  it("flags every risky MCC as high risk, regardless of amount or location", () => {
    for (const mcc of ["5967", "6051", "7995", "7273"]) {
      const verdict = assessChallenge(challenge({ amountUsd: 5, merchant: { mcc } }));
      expect(verdict.level).toBe("high");
      expect(verdict.label).toBe("High risk");
    }
  });

  it("risky MCC outranks the large-amount rule (checked first)", () => {
    const verdict = assessChallenge(challenge({ amountUsd: 5000, merchant: { mcc: "7995" } }));
    expect(verdict.level).toBe("high");
  });

  it("$750 is the review threshold — inclusive", () => {
    expect(assessChallenge(challenge({ amountUsd: 749.99 })).level).toBe("safe");
    expect(assessChallenge(challenge({ amountUsd: 750 })).level).toBe("review");
    expect(assessChallenge(challenge({ amountUsd: 750 })).reason).toMatch(/Large amount/);
  });

  it("missing location downgrades to review", () => {
    const verdict = assessChallenge(
      challenge({ merchant: { city: undefined, country: undefined } }),
    );
    expect(verdict.level).toBe("review");
    expect(verdict.reason).toMatch(/location/);
  });

  it("city alone or country alone counts as a location", () => {
    expect(assessChallenge(challenge({ merchant: { country: undefined } })).level).toBe("safe");
    expect(assessChallenge(challenge({ merchant: { city: undefined } })).level).toBe("safe");
  });

  it("normal purchase reads safe", () => {
    const verdict = assessChallenge(challenge());
    expect(verdict.level).toBe("safe");
    expect(verdict.label).toBe("Looks safe");
  });
});

describe("market utilities", () => {
  it("seriesFor is deterministic per seed and differs across seeds", () => {
    const a1 = seriesFor("USDC:arbitrum", "1D", 0.2);
    const a2 = seriesFor("USDC:arbitrum", "1D", 0.2);
    const b = seriesFor("ETH:ethereum", "1D", 0.2);
    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b);
    expect(a1.length).toBeGreaterThan(2);
  });

  it("changePct reports the first→last percentage move", () => {
    expect(changePct([100, 110])).toBeCloseTo(10);
    expect(changePct([100, 95])).toBeCloseTo(-5);
    // Pinned current behavior: empty series yields NaN — callers guard with
    // `series.length ? changePct(series) : 0` (see WalletTab).
    expect(Number.isNaN(changePct([]))).toBe(true);
  });

  it("normalizeCloses rebases a series to 1.0", () => {
    const n = normalizeCloses([200, 220, 180]);
    expect(n[0]).toBeCloseTo(1);
    expect(n[1]).toBeCloseTo(1.1);
    expect(n[2]).toBeCloseTo(0.9);
  });

  it("compactMoney abbreviates like the Earn TVL pills expect", () => {
    expect(compactMoney(950)).toMatch(/950/);
    expect(compactMoney(1_500_000)).toMatch(/1\.5\s?M|\$1\.5M/i);
  });

  it("mccLabel maps known codes and returns null for unknown", () => {
    expect(mccLabel("7995")).toBeTruthy();
    expect(mccLabel("0000")).toBeNull();
    expect(mccLabel(undefined)).toBeNull();
  });
});

describe("token metadata and ranges", () => {
  it("resolves known tokens case-insensitively", () => {
    expect(tokenMeta("usdc")).toMatchObject({
      symbol: "USDC",
      name: "USD Coin",
      logo: "/coins/usdc.svg",
    });
    expect(tokenMeta("Eth").volatility).toBeGreaterThan(tokenMeta("USDC").volatility);
  });

  it("falls back to a neutral identity for unknown tokens", () => {
    expect(tokenMeta("doge")).toEqual({
      symbol: "DOGE",
      name: "DOGE",
      color: "#8E8E93",
      volatility: 0.02,
    });
  });

  it("exposes every range with a period label", () => {
    expect(RANGES).toEqual(["1D", "1W", "1M", "1Y"]);
    for (const range of RANGES) expect(RANGE_PERIOD_LABEL[range]).toBeTruthy();
  });
});

describe("synthetic series", () => {
  it("always returns SERIES_POINTS points starting at the 1.0 baseline", () => {
    const series = seriesFor("BTC:arbitrum", "1M", 0.03);
    expect(series).toHaveLength(SERIES_POINTS);
    expect(series[0]).toBe(1);
    expect(series.every(Number.isFinite)).toBe(true);
  });

  it("is flat when volatility is zero", () => {
    expect(seriesFor("USDC:base", "1Y", 0)).toEqual(Array(SERIES_POINTS).fill(1));
  });

  it("keeps stablecoins inside a visibly flat band", () => {
    const series = seriesFor("USDC:arbitrum", "1D", tokenMeta("USDC").volatility);
    for (const point of series) {
      expect(point).toBeGreaterThan(0.99);
      expect(point).toBeLessThan(1.01);
    }
  });

  it("bounds even extreme volatility to the documented level band", () => {
    const series = seriesFor("SOL:solana", "1Y", 0.06);
    for (const point of series) {
      expect(point).toBeGreaterThanOrEqual(0.25);
      expect(point).toBeLessThanOrEqual(4);
    }
  });

  it("uses the range as part of the seed", () => {
    expect(seriesFor("ETH:ethereum", "1D", 0.04)).not.toEqual(
      seriesFor("ETH:ethereum", "1W", 0.04),
    );
  });
});

describe("series times and labels", () => {
  afterEach(() => vi.useRealTimers());

  it("spaces timestamps evenly across the requested range", () => {
    const now = new Date("2026-12-26T12:00:00Z").getTime();
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const times = seriesTimes("1W", 8);
    expect(times).toHaveLength(8);
    expect(times[0]).toBe(now - 7 * 24 * 3600e3);
    expect(times.at(-1)).toBe(now);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("formats labels by range and blanks missing ticks", () => {
    const ts = new Date(2026, 11, 26, 13, 5).getTime();
    expect(timeLabel(undefined, "1D")).toBe("");
    expect(timeLabel(ts, "1D")).toMatch(/1:05\s?PM/i);
    expect(timeLabel(ts, "1M")).toMatch(/Dec 26/);
    expect(timeLabel(ts, "1Y")).toMatch(/Dec 26/);
  });

  it("labels today, yesterday, and older days", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, 12, 0));
    expect(dayLabel(new Date(2026, 11, 26, 9, 0).toISOString())).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 25, 23, 0).toISOString())).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 11, 20, 12, 0).toISOString())).toMatch(/Dec 20/);
    expect(dayLabel(new Date(2025, 11, 20, 12, 0).toISOString())).toMatch(/Dec 20, 2025/);
  });

  it("formats clock labels in 12-hour time", () => {
    expect(clockLabel(new Date(2026, 11, 26, 13, 5).toISOString())).toMatch(/1:05\s?PM/i);
  });
});

describe("money and token formatting", () => {
  it("never prints a confident zero for missing money", () => {
    expect(compactMoney(null)).toBe("$—");
    expect(compactMoney(undefined)).toBe("$—");
    expect(compactMoney(Number.NaN)).toBe("$—");
    expect(compactMoney(Number.POSITIVE_INFINITY)).toBe("$—");
  });

  it("abbreviates thousands, millions, and billions", () => {
    expect(compactMoney(999.5)).toBe("$999.50");
    expect(compactMoney(1_250)).toBe("$1.3K");
    expect(compactMoney(19_300_000)).toBe("$19.3M");
    expect(compactMoney(1_200_000_000)).toBe("$1.2B");
  });

  it("uses precision appropriate to the token quantity", () => {
    expect(tokenAmount(null)).toBe("—");
    expect(tokenAmount(undefined)).toBe("—");
    expect(tokenAmount(Number.NaN)).toBe("—");
    expect(tokenAmount(4211.85123)).toBe("4,211.85");
    expect(tokenAmount(12.345678)).toBe("12.3457");
    expect(tokenAmount(0.1234567)).toBe("0.123457");
  });
});

describe("series transforms", () => {
  it("normalizes around the first positive close and neutralizes gaps", () => {
    expect(normalizeCloses([0, 50, 75, -1])).toEqual([1, 1, 1.5, 1]);
    expect(normalizeCloses([])).toEqual([]);
  });

  it("resamples empty, single-point, and multi-point series", () => {
    expect(resample([], 4)).toEqual([1, 1, 1, 1]);
    expect(resample([2.5], 3)).toEqual([2.5, 2.5, 2.5]);
    expect(resample([0, 10], 5)).toEqual([0, 2.5, 5, 7.5, 10]);
  });

  it("blends series by normalized weight", () => {
    const blended = blendSeries([
      { series: [1, 1], weight: 3 },
      { series: [2, 2], weight: 1 },
    ]);
    expect(blended).toHaveLength(32);
    expect(blended.every((point) => point === 1.25)).toBe(true);
    expect(blendSeries([])).toEqual(Array(32).fill(0));
  });

  it("maps sparkline extrema inside the padded box", () => {
    expect(sparklinePoints([0, 5, 10], 102, 52)).toBe("2.0,50.0 51.0,26.0 100.0,2.0");
    expect(sparklinePoints([1, 1], 12, 12)).toBe("2.0,10.0 10.0,10.0");
  });
});

describe("activity presentation", () => {
  it("derives deterministic monograms and palette colors", () => {
    expect(monogram("Blue Bottle Coffee")).toBe("BB");
    expect(monogram("  stripe ")).toBe("ST");
    expect(monogramColor("Blue Bottle")).toBe(monogramColor("Blue Bottle"));
    expect(monogramColor("Blue Bottle")).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it("maps transaction statuses onto labels and tones", () => {
    expect(txStatusMeta("DECLINED")).toEqual({ label: "Declined", tone: "loss" });
    expect(txStatusMeta("failed")).toEqual({ label: "Failed", tone: "loss" });
    expect(txStatusMeta("processing")).toEqual({ label: "Pending", tone: "warning" });
    expect(txStatusMeta("refunded")).toEqual({ label: "Refunded", tone: "info" });
    expect(txStatusMeta("queued")).toEqual({ label: "Scheduled", tone: "muted" });
    expect(txStatusMeta("settled")).toEqual({ label: "Settled", tone: "gain" });
    expect(txStatusMeta("approved")).toEqual({ label: "Completed", tone: "gain" });
    expect(txStatusMeta("mystery")).toEqual({ label: "Mystery", tone: "muted" });
    expect(txStatusMeta("")).toEqual({ label: "—", tone: "muted" });
  });
});
