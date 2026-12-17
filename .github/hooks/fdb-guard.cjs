"use strict";
/**
 * Copilot hook guard for FamilyDashBoard.
 *   node .github/hooks/fdb-guard.cjs pre   — preToolUse: deny generated artifacts in the workspace, destructive git
 *   node .github/hooks/fdb-guard.cjs post  — postToolUse: flag forbidden patterns in edited src files
 * Reads the event JSON on stdin and writes one JSON object to stdout. Any failure returns `{}` (no decision).
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const GENERATED =
  /(\.(log|tmp|bak)|^output\.txt|^stats\.html|^test-results\.json|^(vitest|coverage|tsc)[-_][^/\\]*\.(txt|json))$/i;
const DESTRUCTIVE = [
  [/\bgit\s+push\b[^|;&]*(--force(?![-\w])|\s-f\b)/, "git push --force"],
  [/\bgit\s+reset\s+--hard\b/, "git reset --hard"],
  [/--no-verify\b/, "--no-verify"],
];
const FORBIDDEN_SRC = [
  [/\.innerHTML\s*=\s*(?!["'`]{2}\s*;)/, "innerHTML assignment (rule 3: use textContent)"],
  [
    /_useFahrenheit|getCachedData|setCachedData|setSyncStatus|\bloadStocks\(/,
    "wrong helper name (see Gotchas)",
  ],
  [/upgrade-insecure-requests/, "upgrade-insecure-requests breaks plain-HTTP LAN access (rule 57)"],
];

function readStdin() {
  try {
    return JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    return {};
  }
}

function parseArgs(raw) {
  if (raw && typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function pickPath(args) {
  const value = args.filePath ?? args.path ?? args.file_path ?? args.file;
  return typeof value === "string" ? value : "";
}

function insideRoot(file) {
  const rel = path.relative(ROOT, path.resolve(ROOT, file));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : null;
}

function pre(event, args) {
  const tool = String(event.toolName ?? "");
  const command = typeof args.command === "string" ? args.command : "";
  if (command) {
    for (const [pattern, label] of DESTRUCTIVE) {
      if (pattern.test(command)) {
        return {
          permissionDecision: "deny",
          permissionDecisionReason: `${label} needs explicit user approval. Ask the user before retrying.`,
        };
      }
    }
    return {};
  }
  if (/create|write/i.test(tool)) {
    const rel = insideRoot(pickPath(args));
    if (rel !== null && GENERATED.test(path.basename(rel))) {
      return {
        permissionDecision: "deny",
        permissionDecisionReason: `Generated output belongs in $env:TEMP/FamilyDashBoard/, not ${rel}.`,
      };
    }
  }
  return {};
}

function post(event, args) {
  if (!/replace|edit|create|write|patch/i.test(String(event.toolName ?? ""))) return {};
  const rel = insideRoot(pickPath(args));
  if (rel === null || !/^src[\\/].*\.(ts|html)$/.test(rel)) return {};
  let text;
  try {
    text = fs.readFileSync(path.resolve(ROOT, rel), "utf8");
  } catch {
    return {};
  }
  const hits = FORBIDDEN_SRC.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
  return hits.length > 0 ? { additionalContext: `${rel}: ${hits.join("; ")}` } : {};
}

try {
  const event = readStdin();
  const args = parseArgs(event.toolArgs ?? event.tool_input);
  const result = process.argv[2] === "post" ? post(event, args) : pre(event, args);
  process.stdout.write(JSON.stringify(result));
} catch {
  process.stdout.write("{}");
}
