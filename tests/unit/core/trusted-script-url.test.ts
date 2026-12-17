import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Rules = { createHTML: (s: string) => string; createScriptURL: (s: string) => string };

async function load(): Promise<typeof import("@/core/trusted-types")> {
  vi.resetModules();
  return import("@/core/trusted-types");
}

describe("trustedScriptURL", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, "trustedTypes");
  });

  it("returns the URL unchanged when Trusted Types is unavailable", async () => {
    Reflect.deleteProperty(window, "trustedTypes");
    const { trustedScriptURL } = await load();
    expect(trustedScriptURL("/FamilyDashBoard/sw.js")).toBe("/FamilyDashBoard/sw.js");
  });

  it("registers one policy exposing createScriptURL and reuses it", async () => {
    const createPolicy = vi.fn((_name: string, rules: Rules) => ({
      createHTML: rules.createHTML,
      createScriptURL: rules.createScriptURL,
    }));
    Object.defineProperty(window, "trustedTypes", { value: { createPolicy }, configurable: true });
    const { trustedScriptURL, trustedHTML } = await load();
    trustedScriptURL("/FamilyDashBoard/sw.js");
    trustedScriptURL("/FamilyDashBoard/sw.js");
    trustedHTML("<b>x</b>");
    expect(createPolicy).toHaveBeenCalledTimes(1);
    expect(createPolicy.mock.calls[0]?.[0]).toBe("dashboard");
  });

  it("accepts a same-origin path and an absolute same-origin URL", async () => {
    Object.defineProperty(window, "trustedTypes", {
      value: { createPolicy: (_n: string, r: Rules) => r },
      configurable: true,
    });
    const { trustedScriptURL } = await load();
    expect(trustedScriptURL("/FamilyDashBoard/sw.js")).toBe("/FamilyDashBoard/sw.js");
    const absolute = `${location.origin}/FamilyDashBoard/sw.js`;
    expect(trustedScriptURL(absolute)).toBe(absolute);
  });

  it("rejects a cross-origin script URL", async () => {
    Object.defineProperty(window, "trustedTypes", {
      value: { createPolicy: (_n: string, r: Rules) => r },
      configurable: true,
    });
    const { trustedScriptURL } = await load();
    expect(() => trustedScriptURL("https://evil.example/sw.js")).toThrow(TypeError);
    expect(() => trustedScriptURL("//evil.example/sw.js")).toThrow(TypeError);
  });
});
