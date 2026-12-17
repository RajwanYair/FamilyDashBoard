/**
 * Tests for src/core/freshness.ts
 *
 * Covers: markFresh, formatRelativeTime, freshnessState,
 * renderFreshnessBadge, removeFreshnessBadge, getLastFetchMs.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { MS_PER_MIN } from "../../../src/core/constants";
import {
  markFresh,
  formatRelativeTime,
  freshnessState,
  renderFreshnessBadge,
  removeFreshnessBadge,
  getLastFetchMs,
  getFreshnessSnapshot,
  resetFreshness,
} from "../../../src/core/freshness";

beforeEach(() => {
  resetFreshness();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("formatRelativeTime", () => {
  it("returns 'עכשיו' for < 1 minute", () => {
    expect(formatRelativeTime(0)).toBe("עכשיו");
    expect(formatRelativeTime(59_999)).toBe("עכשיו");
  });

  it("returns minutes for 1-59 minutes", () => {
    expect(formatRelativeTime(60_000)).toBe("לפני 1 דק׳");
    expect(formatRelativeTime(5 * 60_000)).toBe("לפני 5 דק׳");
    expect(formatRelativeTime(59 * 60_000)).toBe("לפני 59 דק׳");
  });

  it("returns hours for 1-23 hours", () => {
    expect(formatRelativeTime(60 * 60_000)).toBe("לפני 1 שע׳");
    expect(formatRelativeTime(3 * 60 * 60_000)).toBe("לפני 3 שע׳");
  });

  it("returns days for 24+ hours", () => {
    expect(formatRelativeTime(24 * 60 * 60_000)).toBe("לפני 1 ימים");
    expect(formatRelativeTime(72 * 60 * 60_000)).toBe("לפני 3 ימים");
  });
});

describe("freshnessState", () => {
  it("returns 'fresh' when within TTL", () => {
    expect(freshnessState(0, 900_000)).toBe("fresh");
    expect(freshnessState(900_000, 900_000)).toBe("fresh");
  });

  it("returns 'aging' when between 1x and 2x TTL", () => {
    expect(freshnessState(900_001, 900_000)).toBe("aging");
    expect(freshnessState(1_800_000, 900_000)).toBe("aging");
  });

  it("returns 'stale' when beyond 2x TTL", () => {
    expect(freshnessState(1_800_001, 900_000)).toBe("stale");
    expect(freshnessState(5_000_000, 900_000)).toBe("stale");
  });

  it("treats a negative age as fresh instead of exposing clock skew", () => {
    expect(freshnessState(-1, 900_000)).toBe("fresh");
  });
});

describe("markFresh / getLastFetchMs", () => {
  it("records timestamp on markFresh", () => {
    vi.setSystemTime(new Date("2025-06-01T12:00:00Z"));
    markFresh("weather");
    expect(getLastFetchMs("weather")).toBe(new Date("2025-06-01T12:00:00Z").getTime());
  });

  it("returns null for unknown card", () => {
    expect(getLastFetchMs("unknown")).toBeNull();
  });

  it("normalizes legacy card ids to the canonical registry id", () => {
    vi.setSystemTime(new Date("2025-06-01T12:00:00Z"));
    markFresh("wx");
    expect(getLastFetchMs("weather")).toBe(Date.now());
    expect(getFreshnessSnapshot("wx")?.cardId).toBe("weather");
  });

  it("keeps an invalid future observation separate from retrieval time", () => {
    vi.setSystemTime(new Date("2025-06-01T12:00:00Z"));
    markFresh("news", { observedAtMs: Date.now() + 10 * MS_PER_MIN });
    const snapshot = getFreshnessSnapshot("news");
    expect(snapshot?.observedAtMs).toBeNull();
    expect(snapshot?.retrievedAtMs).toBe(Date.now());
    expect(snapshot?.ageMs).toBe(0);
  });

  it("uses the provider TTL instead of a universal badge threshold", () => {
    vi.setSystemTime(new Date("2025-06-01T12:00:00Z"));
    markFresh("weather");
    vi.setSystemTime(new Date("2025-06-01T12:20:00Z"));
    const snapshot = getFreshnessSnapshot("weather");
    expect(snapshot?.state).toBe("fresh");
    expect(snapshot?.ttlMs).toBe(30 * 60_000);
  });

  it("preserves the original retrieval time when data is rendered from cache", () => {
    const retrievedAtMs = new Date("2025-06-01T11:40:00Z").getTime();
    const renderedAtMs = new Date("2025-06-01T12:00:00Z").getTime();
    vi.setSystemTime(renderedAtMs);

    markFresh("weather", { retrievedAtMs, renderedAtMs });

    expect(getFreshnessSnapshot("weather")).toMatchObject({
      retrievedAtMs,
      renderedAtMs,
      ageMs: 20 * MS_PER_MIN,
    });
  });
});

describe("renderFreshnessBadge", () => {
  it("creates a <time> element inside container", () => {
    const container = document.createElement("div");
    vi.setSystemTime(new Date("2025-06-01T12:00:00Z"));
    markFresh("stocks");
    const el = renderFreshnessBadge("stocks", container);
    expect(el.tagName).toBe("TIME");
    expect(container.contains(el)).toBe(true);
    expect(el.className).toBe("freshness-badge");
    expect(el.textContent).toBe("עכשיו");
  });

  it("reuses existing badge for same card", () => {
    const container = document.createElement("div");
    markFresh("news");
    const el1 = renderFreshnessBadge("news", container);
    const el2 = renderFreshnessBadge("news", container);
    expect(el1).toBe(el2);
  });

  it("sets data-state attribute based on freshness", () => {
    const container = document.createElement("div");
    vi.setSystemTime(new Date("2025-06-01T12:00:00Z"));
    markFresh("news");
    vi.setSystemTime(new Date("2025-06-01T12:20:00Z")); // 20 min later — aging (> 15 min TTL, < 30 min)
    const el = renderFreshnessBadge("news", container);
    expect(el.dataset["state"]).toBe("aging");
  });

  it("shares one badge between legacy and canonical ids", () => {
    const container = document.createElement("div");
    markFresh("calendar");
    const canonical = renderFreshnessBadge("calendar", container);
    const legacy = renderFreshnessBadge("cal", container);
    expect(legacy).toBe(canonical);
  });
});

describe("removeFreshnessBadge", () => {
  it("removes the badge element from DOM", () => {
    const container = document.createElement("div");
    markFresh("alerts");
    renderFreshnessBadge("alerts", container);
    expect(container.children).toHaveLength(1);
    removeFreshnessBadge("alerts");
    expect(container.children).toHaveLength(0);
  });
});

describe("provider freshness boundary drill (S02-R1)", () => {
  const T0 = new Date("2026-12-17T10:00:00Z").getTime();

  beforeEach(() => {
    vi.setSystemTime(T0);
  });

  it("flips fresh to aging to stale exactly after 1x and 2x TTL", () => {
    const ttl = 10 * MS_PER_MIN;
    expect(freshnessState(ttl, ttl)).toBe("fresh");
    expect(freshnessState(ttl + 1, ttl)).toBe("aging");
    expect(freshnessState(2 * ttl, ttl)).toBe("aging");
    expect(freshnessState(2 * ttl + 1, ttl)).toBe("stale");
  });

  it("falls back to a 15 minute TTL for a card without a provider policy", () => {
    markFresh("unlisted-card");
    expect(getFreshnessSnapshot("unlisted-card")?.ttlMs).toBe(15 * MS_PER_MIN);
  });

  it("gives alerts a shorter TTL than weather and the AI briefing a longer one", () => {
    markFresh("alerts");
    markFresh("weather");
    markFresh("ai-synthesis");
    const alerts = getFreshnessSnapshot("alerts")?.ttlMs ?? 0;
    const weather = getFreshnessSnapshot("weather")?.ttlMs ?? 0;
    const ai = getFreshnessSnapshot("ai-synthesis")?.ttlMs ?? 0;
    expect(alerts).toBeLessThan(weather);
    expect(ai).toBe(4 * 60 * MS_PER_MIN);
  });

  it("accepts an observation up to 5 minutes ahead and rejects one a millisecond later", () => {
    markFresh("weather", { observedAtMs: T0 + 5 * MS_PER_MIN });
    expect(getFreshnessSnapshot("weather")?.observedAtMs).toBe(T0 + 5 * MS_PER_MIN);
    markFresh("weather", { observedAtMs: T0 + 5 * MS_PER_MIN + 1 });
    expect(getFreshnessSnapshot("weather")?.observedAtMs).toBeNull();
  });

  it("ignores non-finite timestamps and uses the retrieval time", () => {
    markFresh("news", { observedAtMs: Number.NaN, retrievedAtMs: Number.POSITIVE_INFINITY });
    const snap = getFreshnessSnapshot("news");
    expect(snap?.observedAtMs).toBeNull();
    expect(snap?.retrievedAtMs).toBe(T0);
  });

  it("never lets a fresh render time hide an old observation", () => {
    const ttl = 15 * MS_PER_MIN;
    markFresh("weather", {
      observedAtMs: T0 - 3 * ttl,
      retrievedAtMs: T0 - 2 * ttl,
      renderedAtMs: T0,
      ttlMs: ttl,
    });
    const snap = getFreshnessSnapshot("weather");
    expect(snap?.state).toBe("stale");
    expect(snap?.ageMs).toBe(3 * ttl);
  });

  it("ages a stored snapshot as the clock advances without a new fetch", () => {
    markFresh("weather", { ttlMs: 10 * MS_PER_MIN });
    expect(getFreshnessSnapshot("weather")?.state).toBe("fresh");
    vi.setSystemTime(T0 + 10 * MS_PER_MIN + 1);
    expect(getFreshnessSnapshot("weather")?.state).toBe("aging");
    vi.setSystemTime(T0 + 20 * MS_PER_MIN + 1);
    expect(getFreshnessSnapshot("weather")?.state).toBe("stale");
  });

  it("clamps a clock that moves backwards to age zero", () => {
    markFresh("weather");
    vi.setSystemTime(T0 - 60 * MS_PER_MIN);
    expect(getFreshnessSnapshot("weather")?.ageMs).toBe(0);
  });

  it("refreshes a mounted badge every 30 seconds and stops ticking after removal", () => {
    markFresh("weather", { ttlMs: 10 * MS_PER_MIN });
    const host = document.createElement("div");
    const badge = renderFreshnessBadge("weather", host);
    expect(badge.dataset["state"]).toBe("fresh");
    vi.setSystemTime(T0 + 11 * MS_PER_MIN);
    vi.advanceTimersByTime(30_000);
    expect(badge.dataset["state"]).toBe("aging");
    removeFreshnessBadge("weather");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears an unmarked badge instead of showing a stale age", () => {
    markFresh("weather");
    const host = document.createElement("div");
    const badge = renderFreshnessBadge("weather", host);
    resetFreshness();
    badge.textContent = "x";
    const rebuilt = renderFreshnessBadge("weather", host);
    expect(rebuilt.textContent).toBe("");
    expect(rebuilt.hasAttribute("datetime")).toBe(false);
  });
});
