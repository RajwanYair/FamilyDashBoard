import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/core/cache", () => ({
  cGet: vi.fn(),
  cGetStale: vi.fn(),
  cSet: vi.fn(),
}));

vi.mock("@/core/provider", () => ({
  getProviderHealth: vi.fn().mockReturnValue({ status: "ok" }),
  recordProviderFailure: vi.fn(),
  recordProviderSuccess: vi.fn(),
}));

vi.mock("@/core/diag", () => ({
  diagLog: vi.fn(),
}));

vi.mock("@/core/provider-toast", () => ({
  notifyProviderBlocked: vi.fn(),
  hasIncidentToast: vi.fn().mockReturnValue(false),
}));

import { createCachedProviderAdapter, ProviderAdapterError } from "@/core/provider-adapter";
import { cGet, cGetStale, cSet } from "@/core/cache";
import { getProviderHealth, recordProviderFailure, recordProviderSuccess } from "@/core/provider";
import { diagLog } from "@/core/diag";
import { hasIncidentToast, notifyProviderBlocked } from "@/core/provider-toast";

describe("createCachedProviderAdapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(cGet).mockReturnValue(null);
    vi.mocked(cGetStale).mockReturnValue(null);
  });

  it("returns fresh cache hits without provider bookkeeping", async () => {
    vi.mocked(cGet).mockReturnValueOnce({ value: 42 });
    const fetchFresh = vi.fn();
    const adapter = createCachedProviderAdapter({
      id: "demo",
      displayName: "Demo",
      cacheKey: "demo-key",
      cacheTtl: 123,
      fetchFresh,
    });

    const result = await adapter.fetch();

    expect(result).toEqual({ ok: true, data: { value: 42 } });
    expect(fetchFresh).not.toHaveBeenCalled();
    expect(recordProviderSuccess).not.toHaveBeenCalled();
  });

  it("stores fresh data and records success", async () => {
    const adapter = createCachedProviderAdapter({
      id: "demo",
      displayName: "Demo",
      cacheKey: "demo-key",
      cacheTtl: 123,
      fetchFresh: vi.fn().mockResolvedValue({ value: 7 }),
      successLog: () => "demo success",
    });

    const result = await adapter.fetch();

    expect(result).toEqual({ ok: true, data: { value: 7 } });
    expect(cSet).toHaveBeenCalledWith("demo-key", { value: 7 });
    expect(recordProviderSuccess).toHaveBeenCalledWith("demo");
    expect(diagLog).toHaveBeenCalledWith("demo success");
  });

  it("returns stale data on failure and records the provider error", async () => {
    vi.mocked(cGetStale).mockReturnValueOnce({ value: 1 });
    const adapter = createCachedProviderAdapter({
      id: "demo",
      displayName: "Demo",
      cacheKey: "demo-key",
      cacheTtl: 123,
      fetchFresh: vi.fn().mockRejectedValue(new Error("boom")),
      failureLog: (message) => `demo failed: ${message}`,
      failureMessage: (message) => `wrapped ${message}`,
    });

    const result = await adapter.fetch();

    expect(result).toEqual({
      ok: false,
      error: "wrapped boom",
      stale: { value: 1 },
    });
    expect(recordProviderFailure).toHaveBeenCalledWith("demo", "unknown");
    expect(diagLog).toHaveBeenCalledWith("demo failed: boom");
  });

  it("preserves an explicitly classified adapter failure stage", async () => {
    const adapter = createCachedProviderAdapter({
      id: "demo-parse",
      displayName: "Demo Parse",
      cacheKey: "demo-parse-key",
      cacheTtl: 123,
      fetchFresh: vi.fn().mockRejectedValue(new ProviderAdapterError("invalid payload", "parse")),
    });

    const result = await adapter.fetch();

    expect(result.ok).toBe(false);
    expect(recordProviderFailure).toHaveBeenCalledWith("demo-parse", "parse");
  });

  it("classifies an HTTP 429 failure as rate-limited", async () => {
    const adapter = createCachedProviderAdapter({
      id: "demo-429",
      displayName: "Demo 429",
      cacheKey: "demo-429-key",
      cacheTtl: 123,
      fetchFresh: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("All proxies failed"), { status: 429 })),
    });

    await adapter.fetch();

    expect(recordProviderFailure).toHaveBeenCalledWith("demo-429", "rate-limited");
  });

  it("keeps other HTTP statuses as unknown failures", async () => {
    const adapter = createCachedProviderAdapter({
      id: "demo-500",
      displayName: "Demo 500",
      cacheKey: "demo-500-key",
      cacheTtl: 123,
      fetchFresh: vi.fn().mockRejectedValue(Object.assign(new Error("boom"), { status: 500 })),
    });

    await adapter.fetch();

    expect(recordProviderFailure).toHaveBeenCalledWith("demo-500", "unknown");
  });

  it("returns a cache failure when the fresh cache read throws", async () => {
    vi.mocked(cGet).mockImplementationOnce(() => {
      throw new Error("storage unavailable");
    });
    const adapter = createCachedProviderAdapter({
      id: "demo-cache-read",
      displayName: "Demo Cache Read",
      cacheKey: "demo-cache-read-key",
      cacheTtl: 123,
      fetchFresh: vi.fn(),
    });

    const result = await adapter.fetch();

    expect(result).toEqual({ ok: false, error: "Cache read failed: storage unavailable" });
    expect(recordProviderFailure).toHaveBeenCalledWith("demo-cache-read", "cache");
  });

  it("returns a cache failure when writing fresh data throws", async () => {
    vi.mocked(cSet).mockImplementationOnce(() => {
      throw new Error("quota exceeded");
    });
    const adapter = createCachedProviderAdapter({
      id: "demo-cache-write",
      displayName: "Demo Cache Write",
      cacheKey: "demo-cache-write-key",
      cacheTtl: 123,
      fetchFresh: vi.fn().mockResolvedValue({ value: 1 }),
    });

    const result = await adapter.fetch();

    expect(result).toEqual({ ok: false, error: "Cache write failed: quota exceeded" });
    expect(recordProviderFailure).toHaveBeenCalledWith("demo-cache-write", "cache");
  });

  it("does not let a stale cache read failure escape the provider result", async () => {
    vi.mocked(cGetStale).mockImplementationOnce(() => {
      throw new Error("stale storage unavailable");
    });
    const adapter = createCachedProviderAdapter({
      id: "demo-stale-read",
      displayName: "Demo Stale Read",
      cacheKey: "demo-stale-read-key",
      cacheTtl: 123,
      fetchFresh: vi.fn().mockRejectedValue(new Error("network down")),
    });

    const result = await adapter.fetch();

    expect(result).toEqual({ ok: false, error: "network down" });
    expect(recordProviderFailure).toHaveBeenCalledWith("demo-stale-read", "unknown");
  });

  it("surfaces provider status from provider health", () => {
    vi.mocked(getProviderHealth).mockReturnValueOnce({ status: "degraded" });
    const adapter = createCachedProviderAdapter({
      id: "demo",
      displayName: "Demo",
      cacheKey: "demo-key",
      cacheTtl: 123,
      fetchFresh: vi.fn(),
    });

    expect(adapter.status()).toBe("degraded");
  });

  it("uses default diagLog format when successLog is not provided", async () => {
    const adapter = createCachedProviderAdapter({
      id: "demo2",
      displayName: "Demo2",
      cacheKey: "demo2-key",
      cacheTtl: 60,
      fetchFresh: vi.fn().mockResolvedValue({ x: 1 }),
      // no successLog provided
    });

    await adapter.fetch();

    // diagLog should NOT have been called with a custom message (successLog is undefined)
    expect(diagLog).not.toHaveBeenCalled();
    expect(recordProviderSuccess).toHaveBeenCalledWith("demo2");
  });

  it("uses default diagLog format when failureLog is not provided", async () => {
    const adapter = createCachedProviderAdapter({
      id: "demo3",
      displayName: "Demo3",
      cacheKey: "demo3-key",
      cacheTtl: 60,
      fetchFresh: vi.fn().mockRejectedValue(new Error("network error")),
      // no failureLog or failureMessage
    });

    const result = await adapter.fetch();

    expect(result.ok).toBe(false);
    expect(result.error).toBe("network error");
    expect(diagLog).toHaveBeenCalledWith("[demo3] network error");
  });

  it("calls notifyProviderBlocked when stale is null and provider status is down", async () => {
    vi.mocked(cGetStale).mockReturnValue(null);
    vi.mocked(getProviderHealth).mockReturnValue({ status: "down" });

    const adapter = createCachedProviderAdapter({
      id: "demo4",
      displayName: "Demo Four",
      cacheKey: "demo4-key",
      cacheTtl: 60,
      fetchFresh: vi.fn().mockRejectedValue(new Error("blocked")),
    });

    await adapter.fetch();

    expect(notifyProviderBlocked).toHaveBeenCalledWith("demo4", "Demo Four");
  });

  it("does NOT call notifyProviderBlocked when stale data is available", async () => {
    vi.mocked(cGetStale).mockReturnValue({ cached: true });
    vi.mocked(getProviderHealth).mockReturnValue({ status: "down" });

    const adapter = createCachedProviderAdapter({
      id: "demo5",
      displayName: "Demo Five",
      cacheKey: "demo5-key",
      cacheTtl: 60,
      fetchFresh: vi.fn().mockRejectedValue(new Error("blocked")),
    });

    await adapter.fetch();

    expect(notifyProviderBlocked).not.toHaveBeenCalled();
  });

  it("does NOT call notifyProviderBlocked when the incident already showed its toast", async () => {
    vi.mocked(cGetStale).mockReturnValue(null);
    vi.mocked(getProviderHealth).mockReturnValue({ status: "down" });
    vi.mocked(hasIncidentToast).mockReturnValue(true);

    const adapter = createCachedProviderAdapter({
      id: "demo6",
      displayName: "Demo Six",
      cacheKey: "demo6-key",
      cacheTtl: 60,
      fetchFresh: vi.fn().mockRejectedValue(new Error("blocked")),
    });

    await adapter.fetch();

    expect(notifyProviderBlocked).not.toHaveBeenCalled();
  });

  it("wraps non-Error throw as a string message", async () => {
    const adapter = createCachedProviderAdapter({
      id: "demo6",
      displayName: "Demo6",
      cacheKey: "demo6-key",
      cacheTtl: 60,
      fetchFresh: vi.fn().mockRejectedValue("plain string error"),
    });

    const result = await adapter.fetch();

    expect(result.ok).toBe(false);
    expect(result.error).toBe("plain string error");
  });
});
