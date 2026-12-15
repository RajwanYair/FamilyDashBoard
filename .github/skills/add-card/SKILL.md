---
name: add-card
description: "Add a new FamilyDashBoard dashboard card end to end. Use when: creating a card under src/cards/, wiring it into the registry, index.html, CSS, i18n, config presets and tests. Complements docs/adding-a-card.md with the repo's hard rules and the checks that catch the usual misses."
argument-hint: "Card id (kebab-case), data source, refresh interval, and tile layout"
---

# Skill: add-card

Follow [docs/adding-a-card.md](../../../docs/adding-a-card.md) for the flow and templates. Use this checklist for the rules that are easy to miss. For the data layer use the `add-api` skill; for a new Worker route use `add-worker-route`.

## Checklist

1. **ID** — lowercase kebab-case. `data-card-id`, the `registerCard()` key, the cache prefix, and any preset/config ids are all the same string (rule 33: `hebrew-cal`, never `hcal`).
2. **Folder** — `src/cards/<id>/` with the loader and an optional `<id>.css`. Look at a small existing card (`countdown`, `motivation`) before writing a new one.
3. **Loader** — `if (!_pageVisible) return;` first; `cGet` / `cSet` / `cGetStale` (`null` on miss, rule 22); `try/catch` + proxy chain + `diagLog()`; `setSync(id, state)`; `textContent`, never unsanitized `innerHTML`; DOM refs in the `el` object.
4. **HTML** — add the slot in `src/index.html` inside the correct `.grid-col-*`. Every `id` a loader reads must exist there (rule 14).
5. **Registry** — `registerCard()` in `src/core/card-registry.ts`; confirm the card appears in the config panel and that hide/restore works.
6. **CSS** — rectangular tile grid (`repeat(auto-fit, minmax(Xpx, 1fr))`, rule 25), custom properties only (rule 2), logical properties for RTL. Remember `base.css`, `components.css`, `scroll.css`, `screen-modes.css` are unlayered and beat layered rules (rule 18).
7. **Strings** — Hebrew copy goes through `src/core/i18n.ts` when other cards do the same; dates use `Intl.DateTimeFormat('he-u-ca-hebrew', …)` (rule 28).
8. **Tests** — `tests/unit/cards/<id>/`: cache hit, cache miss, stale fallback on fetch error, hidden-page no-op, render with long Hebrew/mixed-direction text. Use the `update-tests` skill for helpers.
9. **Phone check** — run the `phone-lan-test` skill and confirm the card shows its full content at 412px.
10. **Docs** — update the card count in `README.md` and the instruction headers only when the count changes; add a CHANGELOG entry.

## Validate

```powershell
npm exec --no -- vitest run tests/unit/cards/<id> --reporter=dot
npm exec --no -- eslint src/cards/<id> --max-warnings 0
npm run check
```

Use `get_errors` on each changed file before running the full gate.
