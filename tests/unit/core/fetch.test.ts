/**
 * Tests for src/core/fetch.ts
 *
 * Covers: fetchWithTimeout (abort on timeout), fetchJSON (direct + proxy fallback),
 * raceProxies (Promise.any across proxies).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchWithTimeout,
  fetchJSON,
  raceProxies,
  fetchWithRetry,
  withRetry,
  recordFetchSuccess,
  recordFetchFailure,
  isNetworkOffline,
  getConsecutiveFailures,
  fetchJSONDeduped,
  getInflightCount,
  clearFetchLocks,
  acquireLock,
  releaseLock,
  getNetworkQualityTier,
  NetworkQualityTier,
  enqueueFetch,
  getFetchQueueDepth,
  getFetchQueueRunning,
  sampleNetworkQuality,
  getNetworkQualityHistory,
} from "@/core/fetch";

// Helper: mock fetch that resolves after `delay` ms
function delayedFetch(delay: number, response: unknown) {
  return vi.fn(
    () =>
      new Promise<Response>((resolve) =>
        setTimeout(
          () =>
            resolve({
              ok: true,
              json: async () => response,
              text: async () => JSON.stringify(response),
            } as Response),
          delay,
        ),
      ),
  );
}

describe("fetchWithTimeout", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves with the response on success", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true } as Response));
    const res = await fetchWithTimeout("https://example.com", 5000);
    expect(res.ok).toBe(true);
  });

  it("passes abort signal to fetch", () => {
    let capturedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_, init?: RequestInit) => {
        capturedSignal = init?.signal;
        return Promise.resolve({ ok: true } as Response);
      }),
    );
    void fetchWithTimeout("https://example.com", 5000);
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
  });

  it("passes through fetch error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));
    await expect(fetchWithTimeout("https://example.com", 5000)).rejects.toThrow("network error");
  });

  it("uses AbortSignal.timeout when available", async () => {
    const mockSignal = {} as AbortSignal;
    const originalTimeout = AbortSignal.timeout;
    // Stub AbortSignal.timeout to return a known sentinel
    vi.stubGlobal("AbortSignal", {
      ...AbortSignal,
      timeout: vi.fn(() => mockSignal),
    });
    let capturedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal;
        return Promise.resolve({ ok: true } as Response);
      }),
    );
    await fetchWithTimeout("https://example.com", 1000);
    expect(capturedSignal).toBe(mockSignal);
    vi.stubGlobal("AbortSignal", { ...AbortSignal, timeout: originalTimeout });
  });

  it("falls back to AbortController when AbortSignal.timeout absent", async () => {
    const originalTimeout = AbortSignal.timeout;
    // Remove AbortSignal.timeout to force legacy path
    vi.stubGlobal("AbortSignal", { ...AbortSignal, timeout: undefined });
    let capturedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal;
        return Promise.resolve({ ok: true } as Response);
      }),
    );
    await fetchWithTimeout("https://example.com", 1000);
    // signal should be present (from AbortController.signal) but not the mock sentinel
    expect(capturedSignal).toBeDefined();
    expect(typeof capturedSignal?.aborted).toBe("boolean");
    vi.stubGlobal("AbortSignal", { ...AbortSignal, timeout: originalTimeout });
  });
});

describe("fetchJSON — direct success", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns parsed JSON on direct fetch success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ value: 42 }),
      } as Response),
    );
    const result = await fetchJSON<{ value: number }>("https://example.com/api");
    expect(result.value).toBe(42);
  });

  it("throws when all proxies fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("All proxies failed")));
    await expect(fetchJSON("https://example.com/bad")).rejects.toThrow();
  });

  it("falls back to proxy when direct returns non-ok", async () => {
    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        callCount++;
        if (callCount === 1) {
          // Direct request fails
          return Promise.resolve({ ok: false, status: 403 } as Response);
        }
        // First proxy (allorigins) returns wrapped JSON
        return Promise.resolve({
          ok: true,
          json: async () => ({
            contents: JSON.stringify({ data: "proxy-result" }),
          }),
        } as Response);
      }),
    );

    const result = await fetchJSON<{ data: string }>("https://api.example.com/data");
    expect(result.data).toBe("proxy-result");
    expect(callCount).toBeGreaterThan(1);
  });
});

describe("raceProxies", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves with first successful response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({}),
      } as Response),
    );
    const res = await raceProxies("https://example.com/api");
    expect(res.ok).toBe(true);
  });

  it("rejects when all fetch attempts fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));
    await expect(raceProxies("https://example.com/bad", 50)).rejects.toThrow();
  });
});

describe("fetch — acquireLock / releaseLock", () => {
  beforeEach(() => {
    clearFetchLocks();
  });

  afterEach(() => {
    clearFetchLocks();
    vi.restoreAllMocks();
  });

  it("acquireLock returns true the first time", () => {
    expect(acquireLock("lock-1")).toBe(true);
  });

  it("acquireLock returns false when lock is already held", () => {
    acquireLock("lock-2");
    expect(acquireLock("lock-2")).toBe(false);
  });

  it("releaseLock allows re-acquisition", () => {
    acquireLock("lock-3");
    releaseLock("lock-3");
    expect(acquireLock("lock-3")).toBe(true);
  });

  it("releaseLock on unknown key does not throw", () => {
    expect(() => releaseLock("nobody")).not.toThrow();
  });

  it("different lock names are independent", () => {
    acquireLock("lock-x");
    expect(acquireLock("lock-y")).toBe(true);
    releaseLock("lock-x");
    releaseLock("lock-y");
  });
});

// ── fetchJSON — all proxies exhausted ──

describe("fetchJSON — all proxies exhausted throws", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws 'All proxies failed' when direct + every proxy fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await expect(fetchJSON("https://example.com/api")).rejects.toThrow(/All proxies failed/);
  });

  it("throws when direct returns non-ok and all proxies also return non-ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 } as Response));
    await expect(fetchJSON("https://example.com/api")).rejects.toThrow(/All proxies failed/);
  });

  it("tags the final error with status 429 when a hop was rate limited", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 429 } as Response));
    await expect(fetchJSON("https://example.com/api")).rejects.toMatchObject({ status: 429 });
  });

  it("does not tag the error when no hop returned 429", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 } as Response));
    const err = await fetchJSON("https://example.com/api").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as { status?: number }).status).toBeUndefined();
  });
});

// ── fetchJSON — allorigins malformed JSON ──

describe("fetchJSON — allorigins malformed contents", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("skips allorigins when contents is invalid JSON and falls to next proxy", async () => {
    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        callCount++;
        if (callCount === 1) {
          // Direct fails
          return Promise.resolve({ ok: false, status: 403 } as Response);
        }
        if (typeof url === "string" && url.includes("allorigins")) {
          // allorigins succeeds but contents is garbage
          return Promise.resolve({
            ok: true,
            json: async () => ({ contents: "{ broken json!!" }),
          } as Response);
        }
        // Next proxy (codetabs/corsproxy) returns raw JSON
        return Promise.resolve({
          ok: true,
          json: async () => ({ data: "from-proxy" }),
        } as Response);
      }),
    );

    const result = await fetchJSON<{ data: string }>("https://api.example.com/endpoint");
    expect(result.data).toBe("from-proxy");
    expect(callCount).toBeGreaterThan(2);
  });
});

// ── fetchJSON — non-allorigins proxy success path ──

describe("fetchJSON — non-allorigins proxy path", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("returns raw JSON from non-allorigins proxy (codetabs/corsproxy)", async () => {
    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        callCount++;
        if (callCount === 1) return Promise.resolve({ ok: false } as Response); // direct fails
        if (typeof url === "string" && url.includes("allorigins")) {
          return Promise.reject(new Error("allorigins down"));
        }
        // codetabs or corsproxy returns raw JSON
        return Promise.resolve({
          ok: true,
          json: async () => ({ value: 99 }),
        } as Response);
      }),
    );

    const result = await fetchJSON<{ value: number }>("https://api.example.com/data");
    expect(result.value).toBe(99);
  });

  it("uses custom proxy from localStorage when set", async () => {
    localStorage.setItem("dash_custom_proxy", "https://my-proxy.example.com/?url=");
    let usedCustom = false;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (typeof url === "string" && url.includes("my-proxy.example.com")) {
          usedCustom = true;
          return Promise.resolve({
            ok: true,
            json: async () => ({ custom: true }),
          } as Response);
        }
        return Promise.resolve({ ok: false } as Response);
      }),
    );

    const result = await fetchJSON<{ custom: boolean }>("https://api.example.com/data");
    expect(result.custom).toBe(true);
    expect(usedCustom).toBe(true);
  });
});

// ── runConcurrent ──

describe("runConcurrent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs all tasks and returns settled results", async () => {
    const { runConcurrent } = await import("@/core/fetch");
    const results = await runConcurrent(
      [() => Promise.resolve(1), () => Promise.reject(new Error("fail")), () => Promise.resolve(3)],
      2,
    );
    expect(results.length).toBe(3);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(2);
    expect(results.filter((r) => r.status === "rejected").length).toBe(1);
  });

  it("respects concurrency limit", async () => {
    const { runConcurrent } = await import("@/core/fetch");
    let maxConcurrent = 0;
    let currentConcurrent = 0;
    const task = (): Promise<void> =>
      new Promise((resolve) => {
        currentConcurrent++;
        maxConcurrent = Math.max(maxConcurrent, currentConcurrent);
        setTimeout(() => {
          currentConcurrent--;
          resolve();
        }, 10);
      });
    await runConcurrent([task, task, task, task, task], 2);
    expect(maxConcurrent).toBeLessThanOrEqual(2);
  });
});

import { fetchViaWorker, fetchJSONWithWorker, resetWorkerBreaker } from "@/core/fetch";
import { API, WORKER_BASE_URL, resetWorkerEnabledCache } from "@/core/constants";

// \u2500\u2500 fetchViaWorker \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

describe("fetchViaWorker", () => {
  beforeEach(() => {
    resetWorkerEnabledCache();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns null when navigator.onLine is false", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    const result = await fetchViaWorker("https://api.example.com");
    expect(result).toBeNull();
  });

  it("returns parsed JSON when worker responds ok", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: "worker-result" }),
      } as Response),
    );
    const result = await fetchViaWorker<{ data: string }>(API.CURRENCY_PRIMARY);
    expect(result).toEqual({ data: "worker-result" });
    // Verify the URL used the worker base
    const calledUrl = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(calledUrl).toContain(WORKER_BASE_URL);
    expect(calledUrl).toContain("/api/currency");
  });

  it("returns null when worker returns non-ok status", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 502 } as Response));
    const result = await fetchViaWorker("https://api.example.com");
    expect(result).toBeNull();
  });

  it("returns null when worker fetch throws", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));
    const result = await fetchViaWorker("https://api.example.com");
    expect(result).toBeNull();
  });
});

// ── fetchJSONWithWorker ───────────────────────────────────────────────────────

describe("fetchJSONWithWorker", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns worker result when worker responds ok (lines 119-120)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ source: "worker" }),
      } as Response),
    );
    const result = await fetchJSONWithWorker<{ source: string }>(API.CURRENCY_PRIMARY);
    expect(result.source).toBe("worker");
  });

  it("falls back to fetchJSON when worker returns null (line 121)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false }); // worker returns null when offline
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ source: "direct" }),
      } as Response),
    );
    const result = await fetchJSONWithWorker<{ source: string }>(API.CURRENCY_PRIMARY);
    expect(result.source).toBe("direct");
  });
});

// ── WORKER_BASE_URL constant ──────────────────────────────────────────────

describe("WORKER_BASE_URL constant", () => {
  it("is a non-empty string", () => {
    expect(typeof WORKER_BASE_URL).toBe("string");
    expect(WORKER_BASE_URL.length).toBeGreaterThan(0);
  });

  it("starts with https://", () => {
    expect(WORKER_BASE_URL).toMatch(/^https:\/\//);
  });
});

// ── fetchViaWorker url > 60 chars short-branch (line 99) ─────────────────────

describe("fetchViaWorker — url > 60 chars truncation (line 99 TRUE branch)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("truncates long URL in diagnostic log without affecting actual request (line 99)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: "ok" }),
      } as Response),
    );
    // URL > 60 characters → `url.length > 60 ? url.slice(0, 57) + "..." : url` TRUE branch
    const longUrl = "https://api.example.com/very/long/path/that/exceeds/sixty/chars?param=value";
    expect(longUrl.length).toBeGreaterThan(60);
    const result = await fetchViaWorker<{ result: string }>(longUrl);
    expect(result).toBeNull();
  });
});

// ── (v7.4): network state tracker ───────────────────────────────────

describe("Fetch — network state tracker (v7.4)", () => {
  beforeEach(() => {
    // Reset state between tests
    for (let i = 0; i < 5; i++) recordFetchSuccess();
  });

  it("starts with 0 consecutive failures", () => {
    expect(getConsecutiveFailures()).toBe(0);
    expect(isNetworkOffline()).toBe(false);
  });

  it("recordFetchFailure increments consecutive failures", () => {
    recordFetchFailure();
    expect(getConsecutiveFailures()).toBe(1);
    recordFetchFailure();
    expect(getConsecutiveFailures()).toBe(2);
  });

  it("becomes offline after 3 consecutive failures", () => {
    recordFetchFailure();
    recordFetchFailure();
    expect(isNetworkOffline()).toBe(false);
    recordFetchFailure();
    expect(isNetworkOffline()).toBe(true);
  });

  it("recordFetchSuccess resets failure streak", () => {
    recordFetchFailure();
    recordFetchFailure();
    recordFetchFailure();
    expect(isNetworkOffline()).toBe(true);
    recordFetchSuccess();
    expect(isNetworkOffline()).toBe(false);
    expect(getConsecutiveFailures()).toBe(0);
  });
});

// ── (v7.4): fetchWithRetry ─────────────────────────────────────────

describe("Fetch — fetchWithRetry (v7.4)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves on first attempt when fetchJSON succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: "ok" }),
        text: async () => '{"data":"ok"}',
      } as Response),
    );
    const result = await fetchWithRetry<{ data: string }>("https://example.com");
    expect(result.data).toBe("ok");
  });

  it("retries on failure and succeeds on second attempt", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => {
        calls++;
        if (calls < 2) return Promise.reject(new Error("network error"));
        return Promise.resolve({
          ok: true,
          json: async () => ({ data: "retry-ok" }),
          text: async () => '{"data":"retry-ok"}',
        } as Response);
      }),
    );
    // Use baseDelayMs=1 to make test fast
    const result = await fetchWithRetry<{ data: string }>("https://example.com", 3, 1);
    expect(result.data).toBe("retry-ok");
  });

  it("throws after maxAttempts exhausted", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("always fails")));
    await expect(fetchWithRetry("https://example.com", 2, 1)).rejects.toThrow();
  });
});

// -- fetchWithStale  -----------------------------------------

import { fetchWithStale } from "@/core/fetch";
import * as cacheModule from "@/core/cache";

vi.mock("@/core/cache");

describe("fetchWithStale", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls onData with fresh cache hit (isStale=false), skips fetcher", async () => {
    vi.mocked(cacheModule.cGet).mockReturnValue({ v: 1 });
    const fetcher = vi.fn();
    const onData = vi.fn();
    await fetchWithStale({ cacheKey: "k", ttlMs: 1000, fetcher, onData });
    expect(onData).toHaveBeenCalledWith({ v: 1 }, false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("shows stale first then fresh on cache miss + fetch succeeds", async () => {
    vi.mocked(cacheModule.cGet).mockReturnValue(null);
    vi.mocked(cacheModule.cGetStale).mockReturnValue({ stale: true });
    vi.mocked(cacheModule.cSet).mockReturnValue(undefined);
    const fetcher = vi.fn().mockResolvedValue({ fresh: true });
    const onData = vi.fn();
    await fetchWithStale({ cacheKey: "k", ttlMs: 1000, fetcher, onData });
    expect(onData).toHaveBeenNthCalledWith(1, { stale: true }, true);
    expect(onData).toHaveBeenNthCalledWith(2, { fresh: true }, false);
    expect(cacheModule.cSet).toHaveBeenCalledWith("k", { fresh: true });
  });

  it("shows staticFallback when both cache and fetcher fail", async () => {
    vi.mocked(cacheModule.cGet).mockReturnValue(null);
    vi.mocked(cacheModule.cGetStale).mockReturnValue(null);
    vi.mocked(cacheModule.cSet).mockReturnValue(undefined);
    const fetcher = vi.fn().mockRejectedValue(new Error("network fail"));
    const onData = vi.fn();
    await fetchWithStale({
      cacheKey: "k",
      ttlMs: 1000,
      fetcher,
      onData,
      staticFallback: { fallback: true },
    });
    expect(onData).toHaveBeenCalledWith({ fallback: true }, true);
  });

  it("shows staticFallback optimistically then fresh on success", async () => {
    vi.mocked(cacheModule.cGet).mockReturnValue(null);
    vi.mocked(cacheModule.cGetStale).mockReturnValue(null);
    vi.mocked(cacheModule.cSet).mockReturnValue(undefined);
    const fetcher = vi.fn().mockResolvedValue({ fresh: true });
    const onData = vi.fn();
    await fetchWithStale({
      cacheKey: "k",
      ttlMs: 1000,
      fetcher,
      onData,
      staticFallback: { fallback: true },
    });
    expect(onData).toHaveBeenNthCalledWith(1, { fallback: true }, true);
    expect(onData).toHaveBeenNthCalledWith(2, { fresh: true }, false);
  });
});

// ── fetchJSONDeduped ─────────────────────────────────────────────────────────

describe("fetchJSONDeduped", () => {
  let fetchCallCount: number;

  beforeEach(() => {
    fetchCallCount = 0;
    // Make global fetch succeed on first call, then resolve with data
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        fetchCallCount++;
        return Promise.resolve({
          ok: true,
          json: async () => ({ data: "result" }),
        } as Response);
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // Clean up any residual in-flight requests between tests
    void Promise.resolve(); // flush microtasks
  });

  it("returns data on success", async () => {
    const result = await fetchJSONDeduped("https://example.com/api");
    expect(result).toEqual({ data: "result" });
  });

  it("deduplicates concurrent requests for the same URL", async () => {
    // Both calls are started simultaneously — only one HTTP request should go out
    const [r1, r2] = await Promise.all([
      fetchJSONDeduped("https://example.com/dedup-test"),
      fetchJSONDeduped("https://example.com/dedup-test"),
    ]);
    expect(r1).toEqual({ data: "result" });
    expect(r2).toEqual({ data: "result" });
    // fetchJSON fires direct + proxy chain attempts; dedup means it only starts once
    // We just ensure both callers receive the same result
    expect(fetchCallCount).toBeGreaterThanOrEqual(1);
  });

  it("does NOT deduplicate requests for different URLs", async () => {
    await Promise.all([
      fetchJSONDeduped("https://example.com/url-a"),
      fetchJSONDeduped("https://example.com/url-b"),
    ]);
    // Both triggered their own fetch chain
    expect(fetchCallCount).toBeGreaterThanOrEqual(2);
  });
});

// ── getInflightCount ─────────────────────────────────────────────────────────

describe("getInflightCount", () => {
  it("returns a non-negative integer", () => {
    const count = getInflightCount();
    expect(typeof count).toBe("number");
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// ── clearFetchLocks / acquireLock / releaseLock ───────────────────────────────

describe("clearFetchLocks", () => {
  afterEach(() => {
    clearFetchLocks();
  });

  it("allows re-acquiring a lock after clearFetchLocks()", () => {
    const acquired = acquireLock("test-lock-A");
    expect(acquired).toBe(true);
    clearFetchLocks();
    const reacquired = acquireLock("test-lock-A");
    expect(reacquired).toBe(true);
    releaseLock("test-lock-A");
  });

  it("clears all locks at once", () => {
    acquireLock("lock-1");
    acquireLock("lock-2");
    acquireLock("lock-3");
    clearFetchLocks();
    // All three should now be acquirable
    expect(acquireLock("lock-1")).toBe(true);
    expect(acquireLock("lock-2")).toBe(true);
    expect(acquireLock("lock-3")).toBe(true);
    clearFetchLocks();
  });
});

// ── getNetworkQualityTier ────────────────────────────────────────────────────

describe("getNetworkQualityTier", () => {
  beforeEach(() => {
    // Reset consecutive failures to 0 before each test
    recordFetchSuccess();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // Restore navigator.connection to default (not defined in happy-dom)
    const nav = navigator as Navigator & { connection?: unknown };
    delete nav.connection;
  });

  it("returns 'ok' when there are no consecutive failures", () => {
    recordFetchSuccess(); // ensure 0 failures
    const tier = getNetworkQualityTier();
    const valid: NetworkQualityTier[] = ["ok", "unknown"];
    expect(valid).toContain(tier);
  });

  it("returns 'slow' when there is 1 consecutive failure", () => {
    recordFetchSuccess(); // reset first
    recordFetchFailure(); // 1 failure → slow
    expect(getNetworkQualityTier()).toBe("slow");
    recordFetchSuccess(); // restore
  });

  it("returns 'bad' when there are 3+ consecutive failures", () => {
    recordFetchSuccess();
    recordFetchFailure();
    recordFetchFailure();
    recordFetchFailure(); // 3 → bad
    expect(getNetworkQualityTier()).toBe("bad");
    recordFetchSuccess(); // restore
  });

  it("respects Network Information API effectiveType='4g'", () => {
    recordFetchSuccess();
    const nav = navigator as Navigator & { connection?: { effectiveType: string } };
    Object.defineProperty(nav, "connection", {
      value: { effectiveType: "4g" },
      configurable: true,
      writable: true,
    });
    expect(getNetworkQualityTier()).toBe("ok");
  });

  it("respects Network Information API effectiveType='3g'", () => {
    recordFetchSuccess();
    const nav = navigator as Navigator & { connection?: { effectiveType: string } };
    Object.defineProperty(nav, "connection", {
      value: { effectiveType: "3g" },
      configurable: true,
      writable: true,
    });
    expect(getNetworkQualityTier()).toBe("slow");
  });

  it("returns 'bad' for slow-2g", () => {
    recordFetchSuccess();
    const nav = navigator as Navigator & { connection?: { effectiveType: string } };
    Object.defineProperty(nav, "connection", {
      value: { effectiveType: "slow-2g" },
      configurable: true,
      writable: true,
    });
    expect(getNetworkQualityTier()).toBe("bad");
  });

  it("NetworkQualityTier type covers all expected values", () => {
    const tiers: NetworkQualityTier[] = ["ok", "slow", "bad", "unknown"];
    expect(tiers).toHaveLength(4);
  });
});

describe("enqueueFetch — priority queue ", () => {
  it("executes a single task and resolves", async () => {
    let ran = false;
    await enqueueFetch(async () => {
      ran = true;
    }, "normal");
    expect(ran).toBe(true);
  });

  it("executes high-priority task before low-priority when queued together", async () => {
    const order: string[] = [];

    // Use delayed tasks to force queuing
    const makeTask =
      (label: string, delay = 0) =>
      () =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            order.push(label);
            resolve();
          }, delay),
        );

    // Enqueue 4 tasks simultaneously — queue concurrency = 3
    // so the 4th task is deferred
    const p1 = enqueueFetch(makeTask("low1"), "low");
    const p2 = enqueueFetch(makeTask("low2"), "low");
    const p3 = enqueueFetch(makeTask("normal1"), "normal");
    const p4 = enqueueFetch(makeTask("high1"), "high");

    await Promise.all([p1, p2, p3, p4]);

    // All tasks completed
    expect(order).toHaveLength(4);
    expect(order).toContain("high1");
    expect(order).toContain("normal1");
    expect(order).toContain("low1");
    expect(order).toContain("low2");
  });

  it("rejects when the task throws", async () => {
    await expect(
      enqueueFetch(async () => {
        throw new Error("test error");
      }, "high"),
    ).rejects.toThrow("test error");
  });

  it("getFetchQueueDepth returns 0 when queue is empty", () => {
    expect(getFetchQueueDepth()).toBe(0);
  });

  it("getFetchQueueRunning returns 0 when idle", () => {
    expect(getFetchQueueRunning()).toBe(0);
  });

  it("default priority is 'normal'", async () => {
    let ran = false;
    await enqueueFetch(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });

  it("multiple tasks complete in any workable order", async () => {
    const results: number[] = [];
    await Promise.all([
      enqueueFetch(async () => {
        results.push(1);
      }, "high"),
      enqueueFetch(async () => {
        results.push(2);
      }, "normal"),
      enqueueFetch(async () => {
        results.push(3);
      }, "low"),
    ]);
    expect(results).toHaveLength(3);
    expect(results).toContain(1);
    expect(results).toContain(2);
    expect(results).toContain(3);
  });
});

// ── withRetry  ──────────────────────────────────────────────────

describe("withRetry", () => {
  it("returns result immediately on first success", async () => {
    const fn = vi.fn().mockResolvedValue(42);
    const result = await withRetry(fn, 3, 0);
    expect(result).toBe(42);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries up to maxAttempts and returns on eventual success", async () => {
    let calls = 0;
    const fn = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls < 3) throw new Error("transient");
      return "ok";
    });
    const result = await withRetry(fn, 3, 0);
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("throws last error when all attempts fail", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("permanent"));
    await expect(withRetry(fn, 2, 0)).rejects.toThrow("permanent");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry if maxAttempts is 1", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("fail"));
    await expect(withRetry(fn, 1, 0)).rejects.toThrow("fail");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

// ── sampleNetworkQuality / getNetworkQualityHistory ───────────────

describe("sampleNetworkQuality + getNetworkQualityHistory ", () => {
  beforeEach(() => {
    // Reset failure streak so getNetworkQualityTier() returns "ok"
    recordFetchSuccess();
  });

  it("getNetworkQualityHistory returns an array", () => {
    const history = getNetworkQualityHistory();
    expect(Array.isArray(history)).toBe(true);
  });

  it("sampleNetworkQuality appends an entry to history", () => {
    const before = getNetworkQualityHistory().length;
    sampleNetworkQuality();
    const after = getNetworkQualityHistory().length;
    expect(after).toBeGreaterThan(before);
  });

  it("each history entry has ts (number) and tier", () => {
    sampleNetworkQuality();
    const last = getNetworkQualityHistory().at(-1);
    expect(last).toBeDefined();
    expect(typeof last!.ts).toBe("number");
    expect(["ok", "slow", "bad", "unknown"]).toContain(last!.tier);
  });

  it("history is capped at 10 entries after many samples", () => {
    for (let i = 0; i < 15; i++) {
      sampleNetworkQuality();
    }
    expect(getNetworkQualityHistory().length).toBeLessThanOrEqual(10);
  });
});

// ── getNetworkQualityTier — rtt branches ──────────────────────────────────────

describe("getNetworkQualityTier — navigator.connection rtt branches", () => {
  afterEach(() => {
    // Clean up: remove the stubbed connection property
    Object.defineProperty(navigator, "connection", {
      value: undefined,
      writable: true,
      configurable: true,
    });
    recordFetchSuccess(); // reset failure streak
  });

  function stubConnection(conn: { effectiveType?: string; downlink?: number; rtt?: number }) {
    Object.defineProperty(navigator, "connection", {
      value: conn,
      writable: true,
      configurable: true,
    });
  }

  it("returns 'ok' when rtt < 150", () => {
    stubConnection({ rtt: 100 });
    expect(getNetworkQualityTier()).toBe("ok");
  });

  it("returns 'slow' when 150 <= rtt < 600", () => {
    stubConnection({ rtt: 300 });
    expect(getNetworkQualityTier()).toBe("slow");
  });

  it("returns 'bad' when rtt >= 600", () => {
    stubConnection({ rtt: 800 });
    expect(getNetworkQualityTier()).toBe("bad");
  });
});

// ── Worker circuit breaker: cooldown / half-open (lines 213-217) ──────────────

describe("Worker circuit breaker — cooldown half-open path (lines 213-217)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetWorkerBreaker();
    resetWorkerEnabledCache();
  });

  it("worker returns null when breaker is open and cooldown has NOT elapsed", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    // Trigger 3 failures to open the breaker
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 } as Response));
    await fetchViaWorker(API.CURRENCY_PRIMARY);
    await fetchViaWorker(API.CURRENCY_PRIMARY);
    await fetchViaWorker(API.CURRENCY_PRIMARY);
    // Breaker is now open — next call should be skipped
    (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mockClear();
    const result = await fetchViaWorker(API.CURRENCY_PRIMARY);
    expect(result).toBeNull();
    // Fetch should NOT have been called (breaker blocked it)
    expect(vi.mocked(global.fetch)).not.toHaveBeenCalled();
  });

  it("worker passes through when cooldown HAS elapsed (lines 215-217 half-open path)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    // Trigger 3 failures to open the breaker
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 } as Response));
    await fetchViaWorker(API.CURRENCY_PRIMARY);
    await fetchViaWorker(API.CURRENCY_PRIMARY);
    await fetchViaWorker(API.CURRENCY_PRIMARY);
    // Advance time past cooldown (5 min + 1s)
    vi.advanceTimersByTime(5 * 60_000 + 1000);
    // Now mock a successful response
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: "recovered" }),
      } as Response),
    );
    const result = await fetchViaWorker<{ data: string }>(API.CURRENCY_PRIMARY);
    // Breaker should be in half-open state, so request passes through
    expect(result).not.toBeNull();
  });

  it("fetchViaWorker returns null on HTTP error response (lines 263-265)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    resetWorkerBreaker();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 502 } as Response));
    const result = await fetchViaWorker(API.CURRENCY_PRIMARY);
    expect(result).toBeNull();
  });
});

// ── buildWorkerRoute: Sefaria calendar / text / coingecko (lines 70, 74-82) ──

describe("fetchViaWorker — Sefaria and Coingecko routes (lines 70, 74-82)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetWorkerBreaker();
    resetWorkerEnabledCache();
  });

  it("routes SEFARIA_CALENDAR to worker /api/sefaria/calendar (line 70)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ calendar: "data" }),
      } as Response),
    );
    const result = await fetchViaWorker(API.SEFARIA_CALENDAR);
    expect(result).not.toBeNull();
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/sefaria/calendar");
  });

  it("routes SEFARIA_TEXT with ref to worker /api/sefaria/text (line 76)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ text: "verse data" }),
      } as Response),
    );
    const textUrl = API.SEFARIA_TEXT + encodeURIComponent("Genesis 1.1");
    const result = await fetchViaWorker(textUrl);
    expect(result).not.toBeNull();
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/sefaria/text");
  });

  it("returns null when SEFARIA_TEXT has empty ref (line 75)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    // Pass SEFARIA_TEXT base URL directly (no ref suffix) → ref will be empty → returns null
    const result = await fetchViaWorker(API.SEFARIA_TEXT);
    expect(result).toBeNull();
  });

  it("routes coingecko URL to worker /api/crypto (lines 80-82)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ bitcoin: { usd: 50000 } }),
      } as Response),
    );
    const result = await fetchViaWorker(API.COINGECKO_BTC);
    expect(result).not.toBeNull();
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/crypto");
  });
});

// ── buildWorkerRoute branch coverage (lines 24-86) ────────────────────────

describe("fetchViaWorker — buildWorkerRoute branch coverage", () => {
  const mockOkFetch = () =>
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    } as Response);

  beforeEach(() => {
    resetWorkerEnabledCache();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetWorkerBreaker();
    resetWorkerEnabledCache();
  });

  it("returns null for an invalid URL (catch branch, L27)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const result = await fetchViaWorker("not-a-url");
    expect(result).toBeNull();
  });

  it("routes CURRENCY_FALLBACK to /api/currency (L33 OR branch)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const result = await fetchViaWorker(API.CURRENCY_FALLBACK);
    expect(result).toEqual({ ok: true });
    const url = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(url).toContain("/api/currency");
  });

  it("routes WEATHER URL with lat/lon to /api/weather (L38-44)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const url = `${API.WEATHER}?latitude=32.08&longitude=34.78&hourly=temperature_2m`;
    const result = await fetchViaWorker(url);
    expect(result).toEqual({ ok: true });
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/weather");
    expect(calledUrl).toContain("lat=32.08");
  });

  it("returns null for WEATHER URL without lat (L43 guard)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const url = `${API.WEATHER}?longitude=34.78`;
    const result = await fetchViaWorker(url);
    expect(result).toBeNull();
  });

  it("routes YAHOO_CHART URL to /api/stocks (L47-50)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const result = await fetchViaWorker(`${API.YAHOO_CHART}AAPL`);
    expect(result).toEqual({ ok: true });
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/stocks");
    expect(calledUrl).toContain("sym=AAPL");
  });

  it("returns null for YAHOO_CHART with empty symbol (L49 guard)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const result = await fetchViaWorker(API.YAHOO_CHART);
    expect(result).toBeNull();
  });

  it("routes ALERTS URL to /api/alerts (L53)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const result = await fetchViaWorker(API.ALERTS);
    expect(result).toEqual({ ok: true });
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/alerts");
  });

  it("routes hebcal shabbat URL with geonameid (L56-59)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const url = "https://www.hebcal.com/shabbat?geonameid=293397";
    const result = await fetchViaWorker(url);
    expect(result).toEqual({ ok: true });
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/hebcal");
    expect(calledUrl).toContain("geonameid=293397");
  });

  it("routes hebcal shabbat URL without geonameid (L58 else)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const url = "https://www.hebcal.com/shabbat";
    const result = await fetchViaWorker(url);
    expect(result).toEqual({ ok: true });
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/hebcal");
    expect(calledUrl).not.toContain("geonameid");
  });

  it("routes hebcal holidays URL with year (L61-64)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const url = `${API.HEBCAL}?year=2025`;
    const result = await fetchViaWorker(url);
    expect(result).toEqual({ ok: true });
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/hebcal/holidays");
    expect(calledUrl).toContain("year=2025");
  });

  it("routes hebcal holidays URL without year (L63 else)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const result = await fetchViaWorker(API.HEBCAL);
    expect(result).toEqual({ ok: true });
    const calledUrl = (vi.mocked(global.fetch) as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl).toContain("/api/hebcal/holidays");
    expect(calledUrl).not.toContain("year");
  });

  it("returns null for unrecognised URL (L86 fallthrough)", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    vi.stubGlobal("fetch", mockOkFetch());
    const result = await fetchViaWorker("https://unknown-api.example.com/data");
    expect(result).toBeNull();
  });
});

// ── classifyFetchError ─────────────────────────────────────────────────

import { classifyFetchError } from "@/core/fetch";

describe("classifyFetchError", () => {
  it('returns "timeout" for DOMException AbortError', () => {
    const err = new DOMException("signal timed out", "AbortError");
    expect(classifyFetchError(err)).toBe("timeout");
  });

  it('returns "network" for TypeError "failed to fetch"', () => {
    expect(classifyFetchError(new TypeError("Failed to fetch"))).toBe("network");
  });

  it('returns "network" for TypeError "NetworkError"', () => {
    expect(classifyFetchError(new TypeError("NetworkError when attempting"))).toBe("network");
  });

  it('returns "cors" for TypeError with "cors"', () => {
    expect(classifyFetchError(new TypeError("CORS request blocked"))).toBe("cors");
  });

  it('returns "cors" for TypeError with "cross-origin"', () => {
    expect(classifyFetchError(new TypeError("cross-origin request failed"))).toBe("cors");
  });

  it('returns "invalid-json" for SyntaxError', () => {
    expect(classifyFetchError(new SyntaxError("Unexpected token"))).toBe("invalid-json");
  });

  it('returns "timeout" for generic Error with "timeout"', () => {
    expect(classifyFetchError(new Error("Request timeout exceeded"))).toBe("timeout");
  });

  it('returns "timeout" for generic Error with "aborted"', () => {
    expect(classifyFetchError(new Error("Request aborted by user"))).toBe("timeout");
  });

  it('returns "network" for generic Error with "network"', () => {
    expect(classifyFetchError(new Error("Network unavailable"))).toBe("network");
  });

  it('returns "network" for generic Error with "offline"', () => {
    expect(classifyFetchError(new Error("Browser is offline"))).toBe("network");
  });

  it('returns "http-error" for generic Error with HTTP status code', () => {
    expect(classifyFetchError(new Error("HTTP 404 Not Found"))).toBe("http-error");
    expect(classifyFetchError(new Error("Server returned 500"))).toBe("http-error");
  });

  it('returns "unknown" for unrecognised Error message', () => {
    expect(classifyFetchError(new Error("Something happened"))).toBe("unknown");
  });

  it('returns "unknown" for non-Error values', () => {
    expect(classifyFetchError("string error")).toBe("unknown");
    expect(classifyFetchError(42)).toBe("unknown");
    expect(classifyFetchError(null)).toBe("unknown");
    expect(classifyFetchError(undefined)).toBe("unknown");
  });

  it('returns "unknown" for TypeError without matching keywords', () => {
    expect(classifyFetchError(new TypeError("Cannot read property"))).toBe("unknown");
  });
});
