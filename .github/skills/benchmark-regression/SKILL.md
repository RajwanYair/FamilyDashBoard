---
name: benchmark-regression
description: "Diagnose FamilyDashBoard test benchmark regressions and manage the timing baseline safely. Use when `npm run check:benchmark` fails, test timings change unexpectedly, or someone asks to inspect, report, or update `scripts/benchmark-baseline.json`."
---

# Benchmark Regression

Use this workflow for test timing regressions. Keep test correctness separate from performance data, and treat the tracked baseline as a reviewed project artifact.

## Workflow

1. Read `scripts/check-benchmark.mjs`, `scripts/benchmark-baseline.json`, and the benchmark-related VS Code tasks before interpreting a failure.
2. Run `npm run bench:report` to collect timings and inspect the slowest files and tests without failing on timing regressions. This still returns a failure if tests fail.
3. If the suite fails, fix or report the test failures first. Do not update the baseline to make failing tests appear acceptable.
4. Compare the reported hot paths with the baseline and determine whether the change is a real regression, expected workload growth, or runtime noise. Read the current thresholds from the script rather than copying their values here.
5. For a regression, inspect the affected test setup and source behavior, make the smallest targeted fix, and rerun the focused test before repeating the benchmark report.
6. Run `npm run check:benchmark` after the focused result is clean to verify the gate.
7. Update `scripts/benchmark-baseline.json` only when tests pass and the changed timing is intentional and accepted. `npm run bench:update` overwrites the tracked baseline; never run it just to silence a failed check.

## Baseline Safety

- Check the current git diff for `scripts/benchmark-baseline.json` before and after any baseline update.
- If no baseline exists, stop before running the gate: the script creates one automatically on first run. Confirm that creating it is intended.
- Do not commit, push, deploy, or publish the baseline unless the user explicitly asks.
- Benchmark JSON is temporary output under the operating system temp directory; keep reports and logs out of the workspace.

## Report

Summarize the failing budget, affected test files, likely cause, focused check run, final gate result, and whether the baseline changed. If test correctness is unresolved, report that separately from timing.
