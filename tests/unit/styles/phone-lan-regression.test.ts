/**
 * Regression guards for phone access over a plain-HTTP LAN origin.
 *
 * - `upgrade-insecure-requests` rewrites same-origin assets to https:// and blanks the page.
 * - An unlayered `:root` in tokens.css overrides every layered responsive `--grid-cols`.
 * - The 768px layout block must reset the 1200px explicit grid columns/direction.
 * - Phone scroll overrides must be unlayered because base.css `body` is unlayered.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string): string => readFileSync(resolve(__dirname, "../../../", p), "utf-8");

const html = read("src/index.html");
const tokens = read("src/styles/tokens.css");
const layout = read("src/styles/layout.css");
const modes = read("src/styles/screen-modes.css");
const scroll = read("src/styles/scroll.css");
const viteConfig = read("vite.config.ts");

describe("phone / LAN access regressions", () => {
  it("CSP does not upgrade same-origin requests to https", () => {
    expect(html).not.toContain("upgrade-insecure-requests");
  });

  it("CSP allows the air-quality and IMS weather origins", () => {
    expect(html).toContain("https://air-quality-api.open-meteo.com");
    expect(html).toContain("https://ims.gov.il");
  });

  it("tokens.css wraps :root in @layer tokens", () => {
    expect(tokens).toMatch(/@layer tokens\s*\{\s*:root\s*\{/);
  });

  it("768px layout block resets explicit grid columns and row direction", () => {
    const block = layout.slice(layout.indexOf("@media (max-width: 768px)"));
    expect(block).toMatch(/\.grid-col-right\s*\{\s*grid-column:\s*1;/);
    expect(block).toMatch(/\.grid-col-right\s*\{\s*flex-direction:\s*column;/);
  });

  it("phone scroll overrides live in unlayered screen-modes.css", () => {
    expect(modes).toMatch(/@media \(max-width: 768px\)\s*\{\s*body\s*\{[^}]*overflow-y:\s*auto/);
    expect(modes).not.toMatch(/@layer/);
  });

  it("screen mode overrides target classes applied by the screen-mode controller", () => {
    expect(modes).toContain("body.screen-tv");
    expect(modes).toContain("body.screen-tablet");
    expect(modes).toContain("body.screen-phone");
    expect(modes).not.toMatch(/body\.mode-(?:tv|tablet|phone)\b/);
    expect(scroll).toContain("body.screen-phone .grids-area");
    expect(scroll).toContain("body.screen-phone .card");
  });

  it("SRI is computed from emitted files, not pre-transform chunk code", () => {
    expect(viteConfig).toContain("writeBundle(options, bundle)");
    expect(viteConfig).not.toMatch(/asset\.code/);
  });
});
