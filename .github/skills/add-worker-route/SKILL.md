---
name: add-worker-route
description: "Add or change a Cloudflare Worker route in worker/src/. Use when: exposing a new upstream API through the edge worker, adding KV stale fallback, updating worker/openapi.yaml, tuning CORS, or writing worker tests. Covers schema validation, normalized envelope, caching, OpenAPI TTL check, and verification."
argument-hint: "Route path, upstream URL, cache TTL, and consuming card"
---

# Skill: add-worker-route

Worker code lives in `worker/src/` (own `package.json`; entry `index.ts`, handlers in `routes/`, helpers in `utils/`, types in `types.ts`). Reuse the closest existing handler in `routes/data.ts` or `routes/feeds.ts` instead of inventing a new shape.

## Steps

1. **Pick the pattern** — read one similar handler end to end (upstream fetch, Valibot schema, KV read/write, stale fallback, envelope).
2. **Schema** — validate the upstream payload with Valibot (the worker's validation library). On invalid data return the stale KV copy when present, otherwise a 502 with a `detail` field. Log with a `[route:name]` prefix.
3. **Handler** — check KV, fetch upstream with a timeout, validate, normalize to the shared type in `src/types/api.ts`, write KV with a TTL, return the `WorkerResponse<T>` envelope (`data`, `stale`, `timestamp`, `provider`).
4. **Routing and CORS** — register the route in `worker/src/index.ts`. The CORS allowlist is intentionally strict; do not widen it to make a LAN test pass.
5. **OpenAPI** — add the path, response schema and TTL to `worker/openapi.yaml` and `worker/API.md`. `node scripts/check-openapi-ttl.mjs` must pass.
6. **Bindings** — new KV/R2/Queue/DO bindings go in `worker/wrangler.toml`. Resource ids stay placeholders; never commit tokens. Deploy is blocked without `CLOUDFLARE_API_TOKEN`; record that rather than faking success.
7. **Tests** — `tests/unit/worker/`: success envelope, invalid-schema 502 with and without stale KV, upstream error, rate limit, and header checks. Mock `fetch` and KV; no live network.
8. **Client** — consume with `fetchJSONWithWorker<T>()` and keep the proxy-chain fallback (rule 19). Add the response type guard next to the type.

## Validate

```powershell
Push-Location worker; npm exec --no -- tsc --noEmit; Pop-Location
npm exec --no -- vitest run tests/unit/worker --reporter=dot
node scripts/check-openapi-ttl.mjs
```

Worker audit: `Push-Location worker; npm audit --audit-level=moderate; Pop-Location`. With the Cloudflare MCP server loaded via `tool_search`, inspect KV keys and deployed routes instead of using the wrangler CLI.
