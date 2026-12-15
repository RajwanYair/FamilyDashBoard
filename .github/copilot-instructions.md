# GitHub Copilot Instructions — FamilyDashBoard v15.7.0

> TypeScript modular TV dashboard (`src/`) · Hebrew RTL · 7 themes · 12 cards · Vite 8 + TS 6.0.3 + Vitest 4.1.6 · Windows + PowerShell
> Canonical gate: `npm run check`. Focused: `npm exec --no -- vitest run <file>` · `npm exec --no -- eslint <path> --max-warnings 0`. Coverage thresholds: `vitest.config.ts`.
> Tooling, agents, prompts, skills, hooks, MCP and token-saving tips: see [AGENTS.md](AGENTS.md). Keep this file short — it loads on every request.

## Mandatory Rules

1. No external JS/CSS libraries or CDNs — zero runtime dependencies
2. No hardcoded colors — use CSS custom properties (`--accent`, etc.)
3. No `innerHTML` with unsanitized data — use `textContent`
4. No sync try/catch on async loaders — use `await` + `safeLoad()`
5. No `self.skipWaiting()` in SW install — only via `SKIP_WAITING` message
6. All async loaders: `if (!_pageVisible) return;` guard at top
7. All fetches: try/catch + proxy fallback (`PROXIES`) + `diagLog()`
8. All API data: `cSet`/`cGet`/`cGetStale` dual-layer cache
9. DOM refs in `el` object — no repeated `getElementById`
10. No duplicate CSS selectors — merge into the first occurrence
11. Verify function names before wiring (`loadAllStocks()` not `loadStocks()`)
12. `_tempUnit` = `'C'`/`'F'` (NOT `_useFahrenheit`)
13. Stock columns: `width` + `flex-shrink: 0` (NOT `min-width`)
14. Grep `id="X"` in `index.html` before keeping any loader — dead elements = dead code
15. Dev tools live in this repo's `package.json` + lockfile (parent `MyScripts/` install remains a supported shared alternative); never add browser/runtime dependencies

## Gotchas

| Wrong             | Correct                   |
| ----------------- | ------------------------- |
| `loadStocks()`    | `loadAllStocks()`         |
| `_useFahrenheit`  | `_tempUnit` (`'C'`/`'F'`) |
| `getCachedData()` | `cGet(key, TTL)`          |
| `setCachedData()` | `cSet(key, data)`         |
| `setSyncStatus()` | `setSync(id, state)`      |

## Conventions

16. Cards register via `registerCard()` / `getCard()` in `src/core/card-registry.ts`
17. Overlays use `<dialog>` + `showModal()` / `close()` — not `<div>` toggling
18. CSS order: `@layer tokens, themes, base, layout, components, animations`. Only tokens, themes, layout and a few other sheets are layered; `base.css`, `components.css`, `scroll.css`, `screen-modes.css` are **unlayered and beat any layered rule**. Responsive overrides that must beat `base.css` (e.g. `body`, `.container`) go in `screen-modes.css`. Keep `:root` in `tokens.css` inside `@layer tokens`
19. Worker fetch: prefer `fetchJSONWithWorker<T>()` when `isWorkerEnabled()`; fall back to the proxy chain
20. 7 themes: black · blue · matrix · amber · purple · rose · high-contrast (`ThemeName` in `types/config.ts`)
21. Commit after each sprint or session: `git add -A && git commit -m "feat|fix|chore: <summary>"` (Conventional Commits)
22. `cGet()` / `cGetStale()` return `null` (never `undefined`) on miss — check `!== null`
23. `dist/` builds with `--base ./` for `file://`: `removeCrossOrigin` strips `crossorigin`, CSP meta, converts `type=module` to a plain IIFE `<script>`
24. Card content: rectangular tile/grid blocks, never plain vertical line lists (`repeat(auto-fit, minmax(Xpx, 1fr))`). Exception: sequential content (news feed, stock rows)
25. Static PWA — no auth, ever (no Google/Facebook/Apple sign-in)
26. Icons and manifests go in `src/public/` (copied verbatim), not `src/assets/` (fingerprinted)
27. Hebrew dates: `Intl.DateTimeFormat('he-u-ca-hebrew', …)` — never compute manually
28. GitHub Actions: `actions/checkout@v4`, `actions/setup-node@v4` (no `@v5`/`@v6`). Bundle-size violations `exit 1`, not `::warning::`
29. CI is one workflow: `.github/workflows/ci.yml` (typecheck → lint → test → build). Do not recreate `ci-v6.yml`
30. PowerShell only — no `tail`/`grep`/`cat`/`head`/`find`/`ls`/`rm`/`export`; chain with `;`; use `Select-String`, `Get-Content`, `Remove-Item`, `$env:VAR =`
31. Pre-release gate: run `.github/instructions/pre-release.instructions.md` before any tag. 0 type/lint/test/markdown errors, no `eslint-disable`, no `@ts-ignore`, no dead code, milestone issues closed
32. `data-card-id` must equal the registry ID exactly (`hebrew-cal`, `calendar`, `motivation` — never `hcal`, `cal`, `moti`)
33. Browsers (`.browserslistrc`): Chrome/Edge 114+, Firefox 128+/ESR, Safari/iOS 17.4+, Opera 100+, Samsung 23+. Playwright smoke + a11y on 11 device projects; visual regression on Chromium only
34. ESM config files use `import.meta.dirname`, never `__dirname`/`require`
35. Build targets stay in sync: tsconfig `ES2024`, Vite `es2024`, lightningcss from `.browserslistrc`
36. Numbers in `.md` files have no thousands separators (`7517`, `200000`)
37. Generated output (coverage, reports, logs, probes) goes to `$env:TEMP/FamilyDashBoard/` — never the workspace

## Phone / LAN Access

57. The CSP in `src/index.html` must not contain `upgrade-insecure-requests` — it rewrites same-origin assets to `https://` and blanks the page on a plain-HTTP LAN origin (`vite preview --host`)
58. Subresource-integrity hashes are computed from emitted files in `writeBundle` (vite.config.ts), never from pre-transform chunk code
59. Verify mobile changes with the `phone-lan-test` skill (Pixel emulation against the LAN IP) before claiming a layout fix
