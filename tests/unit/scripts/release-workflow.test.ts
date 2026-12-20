import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

interface ReleaseStep {
  name?: string;
  uses?: string;
  run?: string;
  with?: {
    files?: string;
    fail_on_unmatched_files?: boolean;
  };
}

const workflowPath = resolve(import.meta.dirname, "../../../.github/workflows/release.yml");
const workflow = parse(readFileSync(workflowPath, "utf8")) as {
  jobs: { release: { permissions: Record<string, string>; steps: ReleaseStep[] } };
};
const steps = workflow.jobs.release.steps;
const publishIndex = steps.findIndex((step) =>
  step.uses?.startsWith("softprops/action-gh-release@"),
);

describe("release workflow", () => {
  it("runs weekly and supports explicit developer dispatch", () => {
    const workflow = parse(readFileSync(workflowPath, "utf8")) as {
      on: { schedule?: Array<{ cron: string }>; workflow_dispatch?: { inputs?: unknown } };
    };

    expect(workflow.on.schedule?.[0]?.cron).toBe("0 10 * * 1");
    expect(workflow.on.workflow_dispatch?.inputs).toBeDefined();
  });

  it("publishes only after signing and provenance steps complete", () => {
    expect(publishIndex).toBeGreaterThan(0);
    const signingIndex = steps.findIndex((step) => step.run?.includes("cosign sign-blob"));
    const provenanceIndex = steps.findIndex((step) =>
      step.uses?.startsWith("actions/attest-build-provenance@"),
    );
    expect(signingIndex).toBeGreaterThanOrEqual(0);
    expect(provenanceIndex).toBeGreaterThanOrEqual(0);
    expect(publishIndex).toBeGreaterThan(signingIndex);
    expect(publishIndex).toBeGreaterThan(provenanceIndex);
    expect(publishIndex).toBe(steps.length - 1);
  });

  it("requires every declared release attachment", () => {
    const publication = steps[publishIndex];
    expect(publication?.with?.fail_on_unmatched_files).toBe(true);
    expect(publication?.with?.files?.trim().split(/\s+/)).toEqual([
      "dist.zip",
      "dist.zip.sha256",
      "dist.zip.bundle",
      "sw.js",
      "sw.js.bundle",
      "dist/rebuilder-manifest.json",
      "rebuilder-manifest.json.bundle",
      "dist/icon.svg",
      "sbom.json",
    ]);
  });

  it("resolves and checks out the requested or latest tag before validation", () => {
    const resolver = steps.find((step) => step.name === "Resolve release tag");
    expect(resolver?.run).toContain("git tag --list 'v*' --sort=-v:refname");
    expect(resolver?.run).toContain("GITHUB_OUTPUT");
    expect(steps.filter((step) => step.uses?.startsWith("actions/checkout@")).length).toBe(2);
  });

  it("validates the tag and same-SHA CI and Pages results before building", () => {
    const tagCheck = steps.findIndex((step) => step.name === "Validate release tag version");
    const hostedProof = steps.findIndex(
      (step) => step.name === "Verify same-SHA CI and Pages deployment",
    );
    const build = steps.findIndex((step) => step.name === "Production build");

    expect(workflow.jobs.release.permissions.actions).toBe("read");
    expect(tagCheck).toBeGreaterThanOrEqual(0);
    expect(hostedProof).toBeGreaterThan(tagCheck);
    expect(build).toBeGreaterThan(hostedProof);
    expect(steps[hostedProof]?.run).toContain("ci.yml");
    expect(steps[hostedProof]?.run).toContain("deploy.yml");
    expect(steps[hostedProof]?.run).toContain("GITHUB_SHA");
  });

  it("sets a commit-derived build timestamp for release and verification builds", () => {
    const releaseTimestamp = steps.find(
      (step) => step.name === "Set deterministic build timestamp",
    );
    const rebuildPath = resolve(
      import.meta.dirname,
      "../../../.github/workflows/rebuild-verify.yml",
    );
    const rebuild = parse(readFileSync(rebuildPath, "utf8")) as {
      jobs: { verify: { steps: ReleaseStep[] } };
    };
    const rebuildTimestamp = rebuild.jobs.verify.steps.find(
      (step) => step.name === "Set deterministic build timestamp",
    );

    expect(releaseTimestamp?.run).toContain("GITHUB_SHA");
    expect(rebuildTimestamp?.run).toContain("git show -s --format=%ct HEAD");
  });

  it("generates and signs the manifest after packaging but before publication", () => {
    const packageIndex = steps.findIndex((step) => step.name === "Package dist");
    const manifestIndex = steps.findIndex((step) => step.name === "Generate rebuilder manifest");
    const checksumIndex = steps.findIndex((step) => step.name === "Generate checksums");
    const signingIndex = steps.findIndex((step) =>
      step.run?.includes("rebuilder-manifest.json.bundle"),
    );

    expect(manifestIndex).toBeGreaterThan(packageIndex);
    expect(checksumIndex).toBeGreaterThan(manifestIndex);
    expect(signingIndex).toBeGreaterThan(checksumIndex);
    expect(publishIndex).toBeGreaterThan(signingIndex);
  });

  it("uses the publisher's archive layout and verifies the published manifest", () => {
    const rebuildPath = resolve(
      import.meta.dirname,
      "../../../.github/workflows/rebuild-verify.yml",
    );
    const rebuild = parse(readFileSync(rebuildPath, "utf8")) as {
      jobs: { verify: { steps: ReleaseStep[] } };
    };
    const zipStep = rebuild.jobs.verify.steps.find((step) => step.name === "Create dist.zip");
    const manifestDownload = rebuild.jobs.verify.steps.find(
      (step) => step.name === "Download official release artefact",
    );
    const manifestVerify = rebuild.jobs.verify.steps.find(
      (step) => step.name === "Verify published manifest inputs",
    );

    expect(zipStep?.run).toContain("bash scripts/package-dist.sh dist-rebuild.zip");
    expect(manifestDownload?.run).toContain('select(.name == "rebuilder-manifest.json")');
    expect(manifestDownload?.run).toContain("expected_manifest_hash");
    expect(manifestVerify?.run).toContain("--verify rebuilder-manifest-release.json");
  });

  it("packages twice and compares the deterministic archive before publishing", () => {
    const packageIndex = steps.findIndex((step) => step.name === "Package dist");
    const reproducibilityIndex = steps.findIndex(
      (step) => step.name === "Verify reproducible package",
    );

    expect(reproducibilityIndex).toBeGreaterThan(packageIndex);
    expect(reproducibilityIndex).toBeLessThan(publishIndex);
    expect(steps[packageIndex]?.run).toContain("scripts/package-dist.sh");
    expect(steps[reproducibilityIndex]?.run).toContain("npm run build");
    expect(steps[reproducibilityIndex]?.run).toContain("cmp dist.zip dist-rebuild.zip");
  });
});
