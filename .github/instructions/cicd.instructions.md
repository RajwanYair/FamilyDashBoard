---
applyTo: "**/*.yml,**/*.yaml,.github/**"
description: "Use when: editing CI/CD workflows, GitHub Actions, or any YAML config."
---

# CI/CD Instructions

## Workflow Standards

- Pin every action by commit SHA with a version comment (`scripts/check-actions-pinned.mjs` enforces it). `actions/checkout` and `actions/setup-node` are on their Node 24 majors (v7); upgrade them together with the other actions and re-run the pin checker.
- Node.js version in CI: **24** — set via `node-version: '24'` in `actions/setup-node`.
- Use the dedicated Pages and Release action majors already present in this repo unless a workflow change explicitly requires otherwise.
- Set `permissions: contents: read` (least privilege)
- Root CI uses the committed `package-lock.json`; `worker/` uses its own committed lockfile
- All workflows install tools via `bash .github/ci/install-tools.sh`
- CI runs local binaries through `npm exec --no --`: `tsc` → `eslint` → `markdownlint-cli2` → `vitest` → `vite build`
- Bundle size violations must `exit 1` — never use `::warning::` for size budget failures
- Deploy via GitHub Pages on push to `main` (`deploy.yml`)
- Release: `release.yml` runs weekly and can be started manually for a tag (`vX.Y.Z`); it does not run on ordinary tag pushes
- Single CI file: `ci.yml` covers all checks. `ci-v6.yml` is deleted — do not recreate it.

## Workflow Map

| Workflow                    | Purpose                                                                      | Trigger                               |
| --------------------------- | ---------------------------------------------------------------------------- | ------------------------------------- |
| `ci.yml`                    | Quality gate for typecheck, lint, docs, tests, security, worker tests, build | push, pull_request, manual            |
| `deploy.yml`                | Build and publish GitHub Pages artifact                                      | push to `main`, manual                |
| `release.yml`               | Build tagged release assets and publish GitHub Release                       | weekly Monday, manual                 |
| `deploy-worker.yml`         | Deploy Cloudflare Worker                                                     | `worker/**` changes on `main`, manual |
| `auto-label.yml`            | Label PRs and issues                                                         | GitHub events                         |
| `dependabot-auto-merge.yml` | Controlled dependency automation                                             | Dependabot PR events                  |

Keep `.github/workflows/README.md` aligned with any workflow changes.

## Tool Install Model

| Context             | How tools are provided                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Local dev           | `npm ci --ignore-scripts` in this checkout; the parent `MyScripts/` install remains supported |
| CI (GitHub Actions) | `.github/ci/install-tools.sh` plus the dedicated `worker/` lockfile                           |

> To update local tool versions: edit this repository's `package.json` and lockfile. Keep the shared `MyScripts` installation aligned for its respective consumers.

## Shared Tooling Layout

- Repository-local Node-based tools live in `node_modules/`; CI-only tools remain installed by `.github/ci/install-tools.sh`; the shared `MyScripts/node_modules/` install remains available to sibling projects.
- Shared reusable config for this project lives in `tooling/`

- Repository-specific workflow logic stays in this workspace
- Do not move project-only paths, aliases, includes, or coverage rules into shared tooling without proving they are reusable

## Commit Convention

`feat:` | `fix:` | `style:` | `docs:` | `ci:` | `chore:`

## Security

- Never log secrets in CI output
- Use `${{ secrets.TOKEN }}` for credentials
- Pin action versions to specific major tags (`@v4`, not `@latest`)
- Prefer explicit job-level permissions if a workflow needs more than `contents: read`

## Editing Rules For `.github/**`

- If you change a workflow, update the markdown that documents it.
- If you add a secret, document where it is required and which workflow consumes it.
- If you change tool versions, keep local developer instructions and CI install instructions in sync.
- Preserve bash syntax inside GitHub Actions even though local interactive commands in this repository use PowerShell.

## GitHub Copilot Code Review

GitHub Copilot can perform PR code reviews. To request one on a PR:

- Use `@github-copilot review` in a PR comment, or enable auto-review in repository settings.
- Copilot review runs after CI passes — treat its output like any reviewer comment.
- Copilot review suggestions are advisory — apply only those that match project rules.
- Do not override Copilot review with `copilot:ignore` without a comment explaining why.
