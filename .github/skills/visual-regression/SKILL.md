---
name: visual-regression
description: "Triage and maintain FamilyDashBoard Playwright visual regression baselines. Use when: tests/e2e/visual-regression.spec.ts fails, snapshots need updating after an intentional UI change, new themes/modes/overlays need baselines, or screenshot diffs look flaky."
argument-hint: "The failing snapshot name, or the UI change that should alter baselines"
---

# Skill: visual-regression

Visual baselines run on Chromium only; other browser/device projects run smoke and accessibility checks. Snapshots live in `tests/e2e/visual-regression.spec.ts-snapshots/` and are named `<theme>-<state>-chromium-win32.png`. Themes under test: black, blue, matrix, amber, purple, rose. Comparison tolerance is `maxDiffPixelRatio: 0.05`.

## Triage a failure

1. Run one snapshot at a time so the diff is readable and the machine is not saturated:

   ```powershell
   npm exec --no -- playwright test tests/e2e/visual-regression.spec.ts --project=chromium --workers=1 --grep "black theme / diag-overlay" --reporter=dot *> "$env:TEMP/FamilyDashBoard/vr.txt"; Get-Content "$env:TEMP/FamilyDashBoard/vr.txt" | Select-Object -Last 30
   ```

2. Open the expected, actual and diff images from `$env:TEMP/FamilyDashBoard/test-results/` with the image viewer.
3. Decide using the table below. Never update a baseline just to turn a red run green.

| Diff shows                                       | Decision                                                             |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| Intentional layout/color change from this task   | Update only the affected snapshot                                    |
| Clock, date, season tint, animation frame        | Freeze time or disable animation in the test, then rerun             |
| Data-dependent text (live weather, stocks, news) | Use the fixtures in `tests/e2e/fixtures.ts`; do not accept live data |
| Overlap, clipping, wrong columns, missing card   | Product bug: fix the CSS or code, keep the baseline                  |

## Update baselines (intentional change only)

```powershell
npm exec --no -- playwright test tests/e2e/visual-regression.spec.ts --project=chromium --workers=1 --grep "<exact snapshot title>" --update-snapshots
```

Then rerun the same command without `--update-snapshots` and confirm it passes. Review `git diff --stat` on the PNGs: only the intended files may change. Commit baselines separately from code.

## Add coverage

- New theme or mode: extend the `THEMES` / `SCREEN_MODES` loops in the spec and generate only the new files.
- New overlay or dialog: open it with the keyboard shortcut or the real control, wait for the `<dialog>` to be open, and snapshot the page after transitions settle.
- Phone and tablet states use viewport overrides inside the test, not a different Playwright project.

## Rules

- Playwright output stays under `$env:TEMP/FamilyDashBoard/` (see `playwright.config.ts`).
- Keep `--workers=1` for snapshot runs; parallel runs cause timing flakes.
- Do not loosen `maxDiffPixelRatio` to hide a regression.
