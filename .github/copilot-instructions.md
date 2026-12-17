# GitHub Copilot Instructions — FamilyDashBoard v15.8.0

> TypeScript modular TV dashboard (`src/`) · Hebrew RTL · 7 themes · 12 cards · Vite 8 + TS 6.0.3 + Vitest 5.1.2 · Windows + PowerShell
> Canonical gate: `npm run check`. Focused: `npm exec --no -- vitest run <file>` · `npm exec --no -- eslint <path> --max-warnings 0`. Coverage thresholds: `vitest.config.ts`.
> Tooling, agents, prompts, skills, hooks, MCP and token-saving tips: see [AGENTS.md](AGENTS.md). Keep this file short — it loads on every request.

## Core Rules

- Keep browser/runtime dependencies at zero. Put development tools in this repo's `package.json` and lockfile; never add JS/CSS CDNs.
- Treat remote data as untrusted: validate API payloads, use `textContent`, and never interpolate unsanitized data into `innerHTML`.
- Async loaders must return early when `_pageVisible` is false and use `await` with `safeLoad()`.
- Use the Worker when enabled, then the established proxy fallback; report failures with `diagLog()` and use the cache APIs for API data.
- Keep DOM references in the module's `el` object. Confirm HTML IDs and exported function names before wiring loaders.
- Register cards through `registerCard()` and keep `data-card-id` identical to the registry ID.
- New overlays use `<dialog>`. This static PWA must not add sign-in or authentication.
- Never call `self.skipWaiting()` during service-worker install; activation is user-triggered through `SKIP_WAITING`.
- Do not commit, push, deploy, publish, or rewrite benchmark baselines unless the user explicitly asks.

## Project Workflow

- Windows commands use PowerShell. Use `npm run check` as the canonical gate and run the narrowest relevant check first.
- Keep generated reports and intermediates under `$env:TEMP/FamilyDashBoard/`, not in the workspace.
- CI is `.github/workflows/ci.yml`; keep SHA-pinned `actions/checkout` and `actions/setup-node` on their current Node 24 majors (v7), and make bundle-size failures exit non-zero.
- Before tagging a release, follow `.github/instructions/pre-release.instructions.md` and require all gates to pass.
- For release, cache/fetch, CSS, TypeScript, tests, and LAN/mobile details, use the matching file-scoped instructions or skills instead of duplicating them here.

## Compatibility Notes

- Browser targets and TypeScript/Vite/CSS build targets are defined in `.browserslistrc`, `tsconfig.json`, and `vite.config.ts`; keep them aligned.
- The local `file://` build uses `--base ./`. Preserve emitted-chunk SRI behavior and never add `upgrade-insecure-requests` to the app CSP; see `workspace.instructions.md` and `phone-lan-test`.
