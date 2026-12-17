import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig, saveConfig } from "@/core/config";
import { LS_CONFIG } from "@/core/constants";
import { DEFAULT_CONFIG } from "@/types/config";

describe("config — storage recovery matrix (S03-R1)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("falls back to defaults for corrupt JSON without throwing", () => {
    localStorage.setItem(LS_CONFIG, "{broken");
    expect(loadConfig().theme).toBe(DEFAULT_CONFIG.theme);
  });

  it.each(["null", "42", '"text"', "[]"])("falls back to defaults for stored %s", (raw) => {
    localStorage.setItem(LS_CONFIG, raw);
    expect(() => loadConfig()).not.toThrow();
    expect(loadConfig().configVersion).toBe(DEFAULT_CONFIG.configVersion);
  });

  it("falls back to defaults when reading storage throws", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(loadConfig().configVersion).toBe(DEFAULT_CONFIG.configVersion);
  });

  it("keeps the previous stored config when a save fails", () => {
    saveConfig({ ...DEFAULT_CONFIG, familyName: "before" });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    expect(() => saveConfig({ ...DEFAULT_CONFIG, familyName: "after" })).not.toThrow();
    vi.restoreAllMocks();
    expect(loadConfig().familyName).toBe("before");
  });

  it("repairs invalid enum values and keeps valid user settings", () => {
    localStorage.setItem(
      LS_CONFIG,
      JSON.stringify({
        configVersion: DEFAULT_CONFIG.configVersion,
        theme: "not-a-theme",
        tempUnit: "K",
        familyName: "keep me",
      }),
    );
    const cfg = loadConfig();
    expect(cfg.theme).toBe(DEFAULT_CONFIG.theme);
    expect(cfg.tempUnit).toBe(DEFAULT_CONFIG.tempUnit);
    expect(cfg.familyName).toBe("keep me");
  });

  it("migrates an old config without losing unrelated settings", () => {
    localStorage.setItem(LS_CONFIG, JSON.stringify({ configVersion: 5, familyName: "old family" }));
    const cfg = loadConfig();
    expect(cfg.configVersion).toBe(DEFAULT_CONFIG.configVersion);
    expect(cfg.familyName).toBe("old family");
  });

  it("round-trips a saved config", () => {
    saveConfig({ ...DEFAULT_CONFIG, familyName: "round trip" });
    expect(loadConfig().familyName).toBe("round trip");
  });
});
