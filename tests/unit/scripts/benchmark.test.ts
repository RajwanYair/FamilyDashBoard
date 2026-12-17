import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(
  resolve(import.meta.dirname, "../../../scripts/check-benchmark.mjs"),
  "utf8",
);
const runner = source.slice(
  source.indexOf("function runTests("),
  source.indexOf("function formatMs"),
);
const checks = source.slice(
  source.indexOf("function fileViolation"),
  source.indexOf("// A file that is slow only"),
);

function evaluateFile(duration: number, baselineMs: number | undefined) {
  const baseline = { files: { "a.test.ts": baselineMs } };
  return runInNewContext(
    `${checks}\ncheckFiles([{ path: "a.test.ts", duration: ${duration} }], baseline);`,
    {
      baseline,
      REGRESSION_THRESHOLD: 0.5,
      ABSOLUTE_SLOW_FILE_MS: 30000,
      formatMs: (ms: number) => `${ms}ms`,
    },
  ) as { path: string; message: string }[];
}

function startRunner() {
  const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
  let reportExists = false;
  const exit = vi.fn();
  const result = runInNewContext(`${runner}\nrunTests();`, {
    RUN_TIMEOUT_MS: 10000,
    HEARTBEAT_MS: 1000,
    BENCHMARK_JSON: "benchmark.json",
    PROJECT_ROOT: ".",
    Date,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console: { log: vi.fn(), error: vi.fn() },
    process: { exit },
    join: (...parts: string[]) => parts.join("/"),
    tmpdir: () => "temp",
    mkdirSync: vi.fn(),
    rmSync: vi.fn(),
    existsSync: () => reportExists,
    statSync: () => ({ size: 2048, mtimeMs: Date.now() }),
    spawn: () => child,
  }) as Promise<number>;
  return {
    child,
    result,
    exit,
    writeReport: () => {
      reportExists = true;
    },
  };
}

describe("benchmark per-file regression check", () => {
  it("flags growth beyond both the ratio and the noise floor", () => {
    expect(evaluateFile(10680, 6250)).toHaveLength(1);
  });

  it("ignores growth inside the noise floor", () => {
    expect(evaluateFile(4000, 1000)).toHaveLength(0);
  });

  it("flags the absolute cap even without a baseline", () => {
    expect(evaluateFile(31000, undefined)).toHaveLength(1);
  });

  it("passes files that are not in the baseline", () => {
    expect(evaluateFile(9000, undefined)).toHaveLength(0);
  });
});

describe("benchmark process completion", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("waits for the real exit even after a report is available", async () => {
    const run = startRunner();
    const settled = vi.fn();
    void run.result.then(settled);
    run.writeReport();
    await vi.advanceTimersByTimeAsync(6000);
    expect(settled).not.toHaveBeenCalled();
    run.child.emit("close", 1);
    await expect(run.result).resolves.toBe(1);
  });

  it("rejects signal termination with an otherwise complete report", async () => {
    const run = startRunner();
    run.writeReport();
    run.child.emit("close", null, "SIGTERM");
    await expect(run.result).resolves.toBe(1);
  });

  it("accepts a zero exit with a report", async () => {
    const run = startRunner();
    run.writeReport();
    run.child.emit("close", 0);
    await expect(run.result).resolves.toBe(0);
  });

  it("rejects missing output even after a zero exit", async () => {
    const run = startRunner();
    run.child.emit("close", 0);
    await expect(run.result).resolves.toBe(1);
  });

  it("fails a hung process even if it wrote a report", async () => {
    const run = startRunner();
    run.writeReport();
    await vi.advanceTimersByTimeAsync(10000);
    await expect(run.result).resolves.toBe(1);
    expect(run.child.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("fails when the child cannot start", async () => {
    const run = startRunner();
    run.child.emit("error", new Error("spawn failed"));
    await expect(run.result).resolves.toBe(1);
  });
});
