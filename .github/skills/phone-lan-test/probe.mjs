// Probe a served FamilyDashBoard build with Playwright device emulation.
// Usage: node probe.mjs <url> [deviceName]   (defaults to "Pixel 7")
import { chromium, devices } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const url = process.argv[2];
const deviceName = process.argv[3] ?? "Pixel 7";
if (!url || !devices[deviceName]) {
  console.error(`Usage: node probe.mjs <url> [deviceName]. Unknown device: ${deviceName}`);
  process.exit(2);
}

const outDir = join(tmpdir(), "FamilyDashBoard");
mkdirSync(outDir, { recursive: true });
const origin = new URL(url).origin;

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices[deviceName] });
await context.addInitScript(() => localStorage.setItem("dash_tour_seen", "1"));
const page = await context.newPage();

const failedAssets = [];
const consoleIssues = [];
page.on("requestfailed", (r) => {
  if (r.url().startsWith(origin)) failedAssets.push(`${r.url()} ${r.failure()?.errorText ?? ""}`);
});
page.on("console", (m) => {
  const t = m.text();
  if (
    m.type() === "error" &&
    /integrity|Content Security Policy|ERR_SSL/i.test(t) &&
    !/violates.*connect-src/i.test(t)
  ) {
    consoleIssues.push(t.slice(0, 200));
  }
});

await page.goto(url, { waitUntil: "load", timeout: 30000 });
await page.waitForTimeout(4000);

const layout = await page.evaluate(() => {
  const root = document.documentElement;
  const heights = [...document.querySelectorAll("[data-card-id]")].map((e) => [
    e.dataset.cardId,
    Math.round(e.getBoundingClientRect().height),
  ]);
  return {
    secureContext: window.isSecureContext,
    clientWidth: root.clientWidth,
    clientHeight: root.clientHeight,
    innerWidth: window.innerWidth,
    scrollWidth: root.scrollWidth,
    scrollHeight: root.scrollHeight,
    gridColumns: getComputedStyle(document.querySelector(".grids-area")).gridTemplateColumns,
    cardCount: heights.length,
    cardHeights: Object.fromEntries(heights),
  };
});

await page.mouse.move(layout.clientWidth / 2, 300);
await page.mouse.wheel(0, 600);
await page.waitForTimeout(500);
const scrolled = await page.evaluate(() => Math.round(window.scrollY));

await page.screenshot({ path: join(outDir, "phone-lan.png") });
await browser.close();

const problems = [];
if (failedAssets.length > 0) problems.push("same-origin requests failed");
if (consoleIssues.length > 0) problems.push("integrity/CSP console errors");
if (layout.scrollWidth > layout.clientWidth + 1) problems.push("horizontal overflow");
if (layout.scrollHeight > layout.clientHeight && scrolled === 0)
  problems.push("page does not scroll");

console.log(
  JSON.stringify(
    { url, deviceName, ...layout, scrolled, failedAssets, consoleIssues, problems },
    null,
    2,
  ),
);
process.exit(problems.length > 0 ? 1 : 0);
