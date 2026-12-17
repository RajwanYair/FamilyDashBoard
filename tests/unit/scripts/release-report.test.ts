import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const reportPath = resolve(import.meta.dirname, "../../../scripts/release-report.mjs");

describe("release report", () => {
  it("does not claim readiness when quality gates are skipped", () => {
    const output = execFileSync(process.execPath, [reportPath, "--no-gates"], {
      encoding: "utf8",
    });

    expect(output).toContain("Quality gates were skipped");
    expect(output).toContain("does not determine release readiness");
    expect(output).not.toContain("All quality gates passed");
    expect(output).not.toContain("Safe to tag and release");
  });
});
