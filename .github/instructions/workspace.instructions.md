---
applyTo: "src/**,worker/**,tests/**,sw.ts,sw.js,vite.config.ts"
description: "Use when: locating files, cache/fetch/SW architecture, keyboard shortcuts, or supported browsers in FamilyDashBoard."
---

# FamilyDashBoard — v15.7.0

TypeScript modular TV dashboard · Vite 8 + TS 6.0.3 + Vitest 4.1.6 · Hebrew RTL · no runtime dependencies · 1920×1080+ always-on display · 7 themes · 3 screen modes · 12 cards

> **Tooling**: root tools resolve from this repo's manifest and lockfile (`npm ci --ignore-scripts`). Worker deps live in `worker/`, CI uses `.github/ci/install-tools.sh`, shared configs are vendored in `tooling/`.
> **Validation**: `npm run check` is the canonical gate. Windows + PowerShell only (rule 31).

## Files

```text
src/                        # TypeScript modular source (Vite build)
src/public/                 # Vite static dir — icon.svg, manifest.webmanifest (NOT src/assets/)
tests/unit/                 # Vitest unit tests · tests/e2e/ Playwright · tests/browser/ Vitest browser mode
worker/                     # Cloudflare Worker (own package.json, openapi.yaml)
sw.ts / sw.js               # ServiceWorker source / reference (compiled to dist/sw.js by build-sw.mjs)
docs/ARCHITECTURE.md        # Runtime structure, cache layers, worker topology
docs/ROADMAP.md             # Strategic plan, stream priorities, work packages and evidence
docs/adr/                   # Accepted architectural decisions
.github/AGENTS.md           # Index of prompts, skills, agents, hooks, MCP servers
```

## Cards (12)

news · weather · stocks · currency · calendar · hebrew-cal · alerts · motivation · tasks · system-info · countdown · video-news

## Architecture

| System   | Pattern                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Cache    | `cGet(key,TTL)` / `cSet(key,data)` / `cGetStale(key)` — in-memory Map + localStorage (`dash_v2_*`, 7-day eviction)                       |
| Fetch    | Worker first (`fetchJSONWithWorker`) → direct → `allorigins` → `codetabs` → `corsproxy.io` · `fetchWithTimeout(url, 8000)` · `diagLog()` |
| SW       | APP_SHELL pre-cache, API cache (7 origins), offline HTML fallback, `VERSION_ACTIVATED` broadcast                                         |
| Init     | `safeLoad()` wrappers → `Promise.allSettled` · per-pane `setInterval` · startup self-check                                               |
| Keyboard | `T` theme · `D` diagnostics · `A` alerts · `S` config · `N` dimmer · `+/-` font · `P` print · `B` bookmarks · `H/?` help · `Esc` close   |
| E2E      | Playwright: Chromium (all tests) · other engines and device projects run smoke + a11y                                                    |

## Shared Tooling

Reusable ESLint, TypeScript base, Stylelint, Vitest base config lives in `tooling/`. Keep repository-specific aliases, include patterns, setup files and coverage settings in the workspace root.

ESM configuration files use `import.meta.dirname`; do not use `__dirname` or `require`.
