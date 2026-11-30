import type { Analysis, Signal, SignalKind } from "./types.js";

const CHECKLIST: Partial<Record<SignalKind, string>> = {
  "dependency-change": "Do the new or updated dependencies have a clear reason, a license you accept and an active maintainer?",
  "lockfile-without-manifest": "Is the lockfile-only change intentional?",
  "manifest-without-lockfile": "Was the lockfile regenerated and committed?",
  "missing-tests": "Is the changed behavior covered by tests, here or elsewhere?",
  "ci-or-workflow-change": "Do workflow changes keep permissions minimal and avoid running untrusted PR code with secrets?",
  "possible-secret": "Is any flagged value a real credential? If so, rotate it, not just delete it.",
  "large-change": "Can the large files be reviewed in parts, or split into smaller PRs?",
  "binary-file": "Is each binary file expected, and where did it come from?",
};

const BASE_CHECKLIST = [
  "Does the PR description match what the diff does?",
  "Are error paths and edge cases handled in the changed code?",
  "Are names, comments and docs updated where behavior changed?",
];

const esc = (s: string): string => s.replace(/\|/g, "\\|").replace(/`/g, "'");

function signalBlock(s: Signal): string {
  const list = s.files.map((f) => `  - \`${esc(f)}\``).join("\n");
  return `- **${s.kind}**: ${s.message}\n${list}`;
}

export function renderSummary(a: Analysis): string {
  const out: string[] = [];
  out.push("# PR review assistant", "");
  out.push(
    `${a.totals.files} file(s) changed, +${a.totals.additions} / -${a.totals.deletions}. ` +
      "Signals below are hints from simple pattern checks, not conclusions.",
    "",
  );

  out.push("## Changed files", "");
  if (a.files.length === 0) {
    out.push("_No changed files found in the diff._", "");
  } else {
    out.push("| File | Status | + | - |", "| --- | --- | ---: | ---: |");
    for (const f of a.files) {
      const name = f.oldPath && f.status === "renamed" ? `${f.oldPath} -> ${f.path}` : f.path;
      out.push(`| \`${esc(name)}\` | ${f.status}${f.binary ? " (binary)" : ""} | ${f.additions} | ${f.deletions} |`);
    }
    out.push("");
  }

  out.push("## Signals", "");
  if (a.signals.length === 0) {
    out.push("_No signals raised. That does not mean the PR is fine._", "");
  } else {
    for (const s of a.signals) out.push(signalBlock(s));
    out.push("");
  }

  out.push("## Review checklist", "");
  for (const s of a.signals) {
    const item = CHECKLIST[s.kind];
    if (item) out.push(`- [ ] ${item}`);
  }
  for (const item of BASE_CHECKLIST) out.push(`- [ ] ${item}`);
  out.push("");
  out.push("_This tool only reads the diff. It does not approve, merge, fix or run PR code._", "");
  return out.join("\n");
}
