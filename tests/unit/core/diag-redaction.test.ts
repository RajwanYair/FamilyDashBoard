import { beforeEach, describe, expect, it } from "vitest";
import { buildDiagExport, clearDiag, diagLog, exportDiagJson, redactUrls } from "@/core/diag";

const SECRET_FEED =
  "https://calendar.google.com/calendar/ical/family%40example.com/private-abc123secret/basic.ics";

describe("redactUrls (S08-R1)", () => {
  it("keeps only the origin of a URL with a secret path", () => {
    const out = redactUrls(`failed for ${SECRET_FEED}`);
    expect(out).toBe("failed for https://calendar.google.com/…");
    expect(out).not.toContain("abc123secret");
  });

  it("drops query strings and fragments", () => {
    const out = redactUrls("GET https://api.example.com/v1/x?token=s3cret#frag failed");
    expect(out).toBe("GET https://api.example.com/… failed");
  });

  it("leaves a bare origin unchanged", () => {
    expect(redactUrls("up: https://example.com")).toBe("up: https://example.com");
  });

  it("redacts every URL in one message and stops at delimiters", () => {
    const out = redactUrls(`a (${SECRET_FEED}), b "https://x.test/p?q=1"`);
    expect(out).not.toContain("private-");
    expect(out).not.toContain("q=1");
    expect(out).toContain("https://x.test/…");
  });

  it("strips credentials embedded in a URL", () => {
    expect(redactUrls("https://user:pw@host.test/path")).toBe("https://host.test/…");
  });

  it("returns text without URLs untouched", () => {
    expect(redactUrls("no links here")).toBe("no links here");
  });

  it("replaces a malformed URL instead of leaking it", () => {
    expect(redactUrls("bad http://[oops")).toBe("bad [url]");
  });
});

describe("diagnostics export redaction (S08-R1)", () => {
  beforeEach(() => clearDiag());

  it("redacts private feed URLs in the structured export and the JSON string", () => {
    diagLog(`FDB-027: [calendar] all sources failed for ${SECRET_FEED}`);
    const built = buildDiagExport();
    expect(built.entries[0]?.msg).not.toContain("abc123secret");
    expect(exportDiagJson()).not.toContain("abc123secret");
    expect(exportDiagJson()).toContain("calendar.google.com");
  });

  it("keeps the local buffer message intact for on-device diagnosis", () => {
    diagLog(`fetch ${SECRET_FEED}`);
    const first = buildDiagExport().entries[0];
    expect(first?.ts).toBeTypeOf("number");
    expect(buildDiagExport().totalCount).toBe(1);
  });
});
