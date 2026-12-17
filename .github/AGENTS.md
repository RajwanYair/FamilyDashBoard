# AI Customizations — FamilyDashBoard

> Version: v15.8.0 · Validation: `npm run check` · Coverage thresholds: see `vitest.config.ts`
> Human index only. The always-on rules live in [copilot-instructions.md](copilot-instructions.md); this file is not auto-loaded.

## Customization Model

| Type                | Location                                              | Loaded                                                 |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------ |
| Repository rules    | `.github/copilot-instructions.md`                     | Always                                                 |
| File-scoped rules   | `.github/instructions/*.instructions.md`              | On `applyTo:` match                                    |
| Legacy prompt files | `.github/prompts/*.prompt.md`                         | Retain for compatibility; do not use for new workflows |
| Agents              | `.github/agents/*.agent.md`                           | On @mention or handoff                                 |
| Skills              | `.github/skills/*/SKILL.md`                           | On description match                                   |
| Hooks               | `.github/hooks/*.json` (+ `.cjs` scripts)             | On tool event                                          |
| MCP servers         | `.vscode/mcp.json` or user profile                    | Per server config                                      |
| Memory              | `/memories/`, `/memories/session/`, `/memories/repo/` | On tool use                                            |

Keep always-on files small: move task-specific detail into a skill or a scoped instruction. Validate frontmatter with `node scripts/lint-instructions.mjs`.

For new reusable workflows, prefer skills. Keep existing prompt files working unless they are deliberately migrated.

## Choosing What To Use

| Need                                | Best Fit                         |
| ----------------------------------- | -------------------------------- |
| Project-wide coding rules           | `copilot-instructions.md`        |
| File-type rules (CSS/TS/HTML/tests) | `instructions/*.instructions.md` |
| Existing prompt compatibility       | `prompts/*.prompt.md`            |
| Specialist persona with tool limits | `agents/*.agent.md`              |
| Multi-step playbook with commands   | `skills/*/SKILL.md`              |
| Deterministic guard or check        | `hooks/*.json` + script          |
| External tools/resources            | MCP servers                      |

## Skills (10)

| Skill                  | Use for                                                                  |
| ---------------------- | ------------------------------------------------------------------------ |
| `add-api`              | New API data source with cache, proxy fallback, sync dot, diagnostics    |
| `add-card`             | New dashboard card end to end (registry, HTML, CSS, i18n, tests)         |
| `add-worker-route`     | New Cloudflare Worker route (schema, KV stale, OpenAPI, CORS, tests)     |
| `benchmark-regression` | Diagnose benchmark failures and protect the tracked timing baseline      |
| `debug-fetch`          | Broken fetches, stale panes, proxy chain failures                        |
| `phone-lan-test`       | Test the built app from a phone or Pixel emulation over the LAN          |
| `release`              | Versioned release checklist                                              |
| `update-tests`         | Add or repair Vitest coverage                                            |
| `visual-regression`    | Playwright visual snapshot triage, baseline updates, theme/mode coverage |
| `workspace-optimize`   | Clean generated files, enforce `$TEMP`, audit VS Code config             |

## Agents (3) and Subagents

- **`@api-integrator`** — API, fetch, proxy, caching, worker, sync dots
- **`@dashboard-designer`** — RTL, themes, CSS, cards, TV readability
- **`@quality-reviewer`** — pre-release gates, coverage, dead code, lint compliance
- **`Explore`** — read-only multi-file search and Q&A

## Existing Prompt Files (Legacy)

| Group    | Prompts                                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Planning | `/sprint` · `/roadmap-status` · `/roadmap-update` · `/version-bump` · `/release-check` · `/production-audit`                     |
| Build    | `/add-card` · `/add-api` · `/add-section` · `/worker-route` · `/modernize-tooling`                                               |
| Quality  | `/fix-lint` · `/fix-quality` · `/test-coverage` · `/code-review` · `/optimize-code` · `/card-contract-audit` · `/browser-compat` |
| Security | `/security-audit`                                                                                                                |
| Debug    | `/debug-card` · `/worker-debug` · `/kv-stale-audit`                                                                              |
| Hygiene  | `/clean-workspace` · `/optimize-workspace`                                                                                       |

## Hooks

`.github/hooks/fdb-guard.json` runs `fdb-guard.cjs` through the Copilot harness (`version: 1`, camelCase events, command type).

| Event         | Behavior                                                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preToolUse`  | Denies new generated artifacts (`*.log`, `*.tmp`, reports) written into the workspace and destructive git commands (`push --force`, `reset --hard`, `--no-verify`)      |
| `postToolUse` | After an edit to `src/**`, adds one line of context if the file contains a forbidden pattern (`innerHTML =`, `_useFahrenheit`, `getCachedData`, hex colors in card CSS) |

Hooks return `{}` (no decision) on any parse error. Verify with `node .github/hooks/fdb-guard.cjs < fixture.json`. Message-only hooks (`"type": "message"`) are not a supported hook type and were removed.

## MCP Servers (`.vscode/mcp.json`)

| Server                | Type           | Role                                                       |
| --------------------- | -------------- | ---------------------------------------------------------- |
| `github`              | http           | PRs, issues, code search, workflow runs                    |
| `fetch`               | stdio          | Probe upstream APIs (Open-Meteo, Hebcal, Yahoo, CoinGecko) |
| `filesystem`          | stdio          | Workspace file ops outside the editor tools                |
| `gitkraken`           | http           | Blame, log, diff                                           |
| `playwright`          | stdio          | Browser automation and screenshots                         |
| `chrome-devtools`     | stdio          | Performance traces, network, console, device emulation     |
| `context7`            | stdio          | Current docs for Vite, Vitest, Playwright, Hono, Valibot   |
| `cloudflare`          | streamableHttp | Workers, KV, D1, R2                                        |
| `memory`              | stdio          | Cross-session knowledge graph                              |
| `sequential-thinking` | stdio          | Multi-factor reasoning                                     |

All MCP tools are deferred — load them with `tool_search` before first use. Full details: [copilot/MCP_SERVERS.md](copilot/MCP_SERVERS.md).

## Working Conventions For Agents

- Use `get_errors` for editor diagnostics and focused checks; use named workspace tasks or repository scripts for repeatable test/build gates.
- Call `vscode_listCodeUsages` before `vscode_renameSymbol`; batch independent edits with `multi_replace_string_in_file`.
- PowerShell only. Redirect long output to `$env:TEMP/FamilyDashBoard/` and read the file.
- Prefer scoped instructions for file-specific rules and skills for repeatable workflows. Keep always-loaded instructions short.

## Extension-Aware Shortcuts

| Extension                       | Replaces                                          |
| ------------------------------- | ------------------------------------------------- |
| ESLint / Stylelint              | Single-file `eslint` / `stylelint` runs           |
| markdownlint                    | `markdownlint-cli2` for one file                  |
| Code Spell Checker              | Manual Hebrew and English spell checks            |
| Error Lens                      | Re-explaining visible diagnostics                 |
| Coverage Gutters                | Parsing `lcov.info`                               |
| Version Lens                    | `npm outdated`                                    |
| Baseline Lens                   | Browser feature support against `.browserslistrc` |
| 42Crunch OpenAPI                | Manual validation of `worker/openapi.yaml`        |
| Even Better TOML                | Schema checks for `worker/wrangler.toml`          |
| axe Accessibility Linter        | Early HTML/accessibility diagnostics              |
| Chat Customizations Evaluations | Reviewing prompt, skill and instruction quality   |

## Production Readiness Gate

Run `npm run check`. Individual gates: `npx tsc --noEmit` · `npx eslint . --max-warnings 0` · `npx stylelint "src/**/*.css" --max-warnings 0` · `npm run lint:md` · `npx vitest run` · `npx playwright test` · `node scripts/check-bundle-size.mjs` · `node scripts/check-owasp.mjs` · `node scripts/check-actions-pinned.mjs`. No generated files in the workspace root; all intermediates go to `$env:TEMP/FamilyDashBoard/`.
