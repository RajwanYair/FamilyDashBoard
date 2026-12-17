import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cEvict, cGet, cGetStale, cSet } from "@/core/cache";
import { LS_MAX_AGE, LS_PREFIX } from "@/core/constants";

let n = 0;
let KEY = "";

describe("cache — storage recovery matrix (S03-R1)", () => {
  beforeEach(() => {
    KEY = `recovery-probe-${++n}`;
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  it("serves the in-memory value when localStorage writes are denied", () => {
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(() => cSet(KEY, { v: 1 })).not.toThrow();
    expect(cGet<{ v: number }>(KEY, 60_000)).toEqual({ v: 1 });
    expect(cGetStale<{ v: number }>(KEY)).toEqual({ v: 1 });
  });

  it("does not throw when the whole localStorage object is inaccessible", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(() => cSet(KEY, { v: 2 })).not.toThrow();
    expect(cGetStale<{ v: number }>(KEY)).toEqual({ v: 2 });
  });

  it("evicts expired entries and retries when storage is full", () => {
    localStorage.setItem(
      `${LS_PREFIX}old`,
      JSON.stringify({ data: 1, ts: Date.now() - LS_MAX_AGE - 1 }),
    );
    const real = localStorage.setItem.bind(localStorage);
    let first = true;
    vi.spyOn(localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (first) {
        first = false;
        throw new DOMException("quota", "QuotaExceededError");
      }
      real(k, v);
    });
    cSet("fresh", { ok: true });
    expect(localStorage.getItem(`${LS_PREFIX}old`)).toBeNull();
    expect(localStorage.getItem(`${LS_PREFIX}fresh`)).not.toBeNull();
  });

  it("treats corrupt JSON as a miss and keeps stale reads null", () => {
    localStorage.setItem(`${LS_PREFIX}${KEY}`, "{not json");
    expect(cGet(KEY, 60_000)).toBeNull();
    expect(cGetStale(KEY)).toBeNull();
  });

  it("treats a JSON null entry as a miss", () => {
    localStorage.setItem(`${LS_PREFIX}${KEY}`, "null");
    expect(cGet(KEY, 60_000)).toBeNull();
    expect(cGetStale(KEY)).toBeNull();
  });

  it("returns null, not undefined, for a stored entry that has no data field", () => {
    localStorage.setItem(`${LS_PREFIX}${KEY}`, JSON.stringify({ ts: Date.now() }));
    expect(cGetStale(KEY)).toBeNull();
  });

  it("keeps falsy but valid cached values", () => {
    localStorage.setItem(`${LS_PREFIX}zero`, JSON.stringify({ data: 0, ts: Date.now() }));
    localStorage.setItem(`${LS_PREFIX}no`, JSON.stringify({ data: false, ts: Date.now() }));
    expect(cGetStale("zero")).toBe(0);
    expect(cGetStale("no")).toBe(false);
  });

  it("keeps last usable data after expiry for the stale fallback only", () => {
    cSet(KEY, { v: 3 });
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect(cGet(KEY, 60_000)).toBeNull();
    expect(cGetStale<{ v: number }>(KEY)).toEqual({ v: 3 });
  });

  it("evicts corrupt and expired entries but keeps current ones and foreign keys", () => {
    localStorage.setItem(`${LS_PREFIX}bad`, "{");
    localStorage.setItem(
      `${LS_PREFIX}expired`,
      JSON.stringify({ data: 1, ts: Date.now() - LS_MAX_AGE - 1 }),
    );
    localStorage.setItem(`${LS_PREFIX}current`, JSON.stringify({ data: 1, ts: Date.now() }));
    localStorage.setItem("foreign", "{");
    cEvict();
    expect(localStorage.getItem(`${LS_PREFIX}bad`)).toBeNull();
    expect(localStorage.getItem(`${LS_PREFIX}expired`)).toBeNull();
    expect(localStorage.getItem(`${LS_PREFIX}current`)).not.toBeNull();
    expect(localStorage.getItem("foreign")).toBe("{");
  });
});
