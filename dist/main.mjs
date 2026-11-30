// src/main.ts
import { appendFileSync, readFileSync } from "node:fs";

// src/diff.ts
function parseDiff(diff) {
  const files = [];
  let cur = null;
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      if (cur) files.push(cur);
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      const a = m?.[1] ?? "";
      const b = m?.[2] ?? a;
      cur = {
        path: b,
        status: "modified",
        additions: 0,
        deletions: 0,
        addedLines: [],
        binary: false
      };
      if (a !== b) cur.oldPath = a;
      inHunk = false;
      continue;
    }
    if (!cur) continue;
    if (!inHunk) {
      if (line.startsWith("new file mode")) cur.status = "added";
      else if (line.startsWith("deleted file mode")) cur.status = "deleted";
      else if (line.startsWith("rename from ")) {
        cur.status = "renamed";
        cur.oldPath = line.slice("rename from ".length);
      } else if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) {
        cur.binary = true;
      } else if (line.startsWith("@@")) {
        inHunk = true;
      }
      continue;
    }
    if (line.startsWith("@@")) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) {
      cur.additions++;
      cur.addedLines.push(line.slice(1));
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      cur.deletions++;
    }
  }
  if (cur) files.push(cur);
  return files;
}

// src/analyze.ts
var MANIFESTS = [
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "Pipfile",
  "go.mod",
  "Cargo.toml",
  "Gemfile",
  "pom.xml",
  "build.gradle",
  "composer.json"
];
var LOCKFILES = [
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "poetry.lock",
  "Pipfile.lock",
  "go.sum",
  "Cargo.lock",
  "Gemfile.lock",
  "composer.lock"
];
var SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|rb|java|kt|php|c|cc|cpp|cs|swift)$/;
var TEST_PATH = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;
var SECRET_LINE = /(AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|(api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{12,}["'])/i;
var LARGE_CHANGE_LINES = 400;
var base = (p) => p.split("/").pop() ?? p;
var isTestFile = (p) => TEST_PATH.test(p);
var isSourceFile = (p) => SOURCE_EXT.test(p) && !isTestFile(p);
function dependencyLinesTouched(f) {
  const name = base(f.path);
  if (name === "package.json") {
    const META = /* @__PURE__ */ new Set(["name", "version", "description", "main", "module", "type", "license", "author", "homepage"]);
    return f.addedLines.filter((l) => {
      const m = /^\s*"([^"]+)"\s*:\s*"[~^<>=*\w.\-:/@]+",?\s*$/.exec(l);
      return m !== null && !META.has(m[1] ?? "");
    }).length;
  }
  return f.addedLines.filter((l) => l.trim() !== "" && !l.trim().startsWith("#")).length;
}
function analyzeFiles(files) {
  const signals = [];
  const manifests = files.filter((f) => MANIFESTS.includes(base(f.path)));
  const lockfiles = files.filter((f) => LOCKFILES.includes(base(f.path)));
  const depManifests = manifests.filter((f) => dependencyLinesTouched(f) > 0);
  if (depManifests.length > 0) {
    signals.push({
      kind: "dependency-change",
      message: "Dependency declarations may have changed. Worth checking that new packages are needed, maintained and pinned as expected.",
      files: depManifests.map((f) => f.path)
    });
  }
  for (const lock of lockfiles) {
    const dir = lock.path.includes("/") ? lock.path.slice(0, lock.path.lastIndexOf("/") + 1) : "";
    const hasManifest = manifests.some((m) => m.path.startsWith(dir));
    if (!hasManifest) {
      signals.push({
        kind: "lockfile-without-manifest",
        message: "A lockfile changed but no manifest in the same folder did. This could be a transitive update or an unintended refresh.",
        files: [lock.path]
      });
    }
  }
  for (const m of depManifests) {
    const dir = m.path.includes("/") ? m.path.slice(0, m.path.lastIndexOf("/") + 1) : "";
    const hasLock = lockfiles.some((l) => l.path.startsWith(dir));
    if (!hasLock && ["package.json", "Cargo.toml", "Gemfile", "composer.json", "go.mod"].includes(base(m.path))) {
      signals.push({
        kind: "manifest-without-lockfile",
        message: "A manifest changed without a matching lockfile change in this diff. The lockfile may be out of date.",
        files: [m.path]
      });
    }
  }
  const touchedTests = files.filter((f) => isTestFile(f.path) && f.status !== "deleted");
  const modifiedSource = files.filter((f) => f.status === "modified" && isSourceFile(f.path));
  if (modifiedSource.length > 0 && touchedTests.length === 0) {
    signals.push({
      kind: "missing-tests",
      message: "Source files were modified and no test files appear in this diff. Tests may exist elsewhere, or may be missing.",
      files: modifiedSource.map((f) => f.path)
    });
  }
  const ci = files.filter((f) => /^\.github\/workflows\//.test(f.path) || f.path === "action.yml");
  if (ci.length > 0) {
    signals.push({
      kind: "ci-or-workflow-change",
      message: "CI or workflow files changed. These can alter permissions or what runs on pushes and PRs.",
      files: ci.map((f) => f.path)
    });
  }
  const secretFiles = files.filter((f) => f.addedLines.some((l) => SECRET_LINE.test(l)));
  if (secretFiles.length > 0) {
    signals.push({
      kind: "possible-secret",
      message: "Added lines resemble credentials or private keys. This is a pattern match and may be a false positive.",
      files: secretFiles.map((f) => f.path)
    });
  }
  const large = files.filter((f) => f.additions + f.deletions >= LARGE_CHANGE_LINES && !LOCKFILES.includes(base(f.path)));
  if (large.length > 0) {
    signals.push({
      kind: "large-change",
      message: `Files with ${LARGE_CHANGE_LINES}+ changed lines may be hard to review in one pass.`,
      files: large.map((f) => f.path)
    });
  }
  const binaries = files.filter((f) => f.binary);
  if (binaries.length > 0) {
    signals.push({
      kind: "binary-file",
      message: "Binary files cannot be reviewed from the diff.",
      files: binaries.map((f) => f.path)
    });
  }
  return {
    files,
    totals: {
      files: files.length,
      additions: files.reduce((n, f) => n + f.additions, 0),
      deletions: files.reduce((n, f) => n + f.deletions, 0)
    },
    signals
  };
}
function analyzeDiff(diff) {
  return analyzeFiles(parseDiff(diff));
}

// src/github.ts
async function fetchPrDiff(ref, token, fetchImpl = fetch, apiUrl = "https://api.github.com") {
  if (!/^[\w.-]+\/[\w.-]+$/.test(ref.repository) || ref.repository.split("/").some((p) => /^\.+$/.test(p))) throw new Error(`Invalid repository: ${ref.repository}`);
  if (!Number.isInteger(ref.number) || ref.number <= 0) throw new Error(`Invalid PR number: ${ref.number}`);
  const res = await fetchImpl(`${apiUrl}/repos/${ref.repository}/pulls/${ref.number}`, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github.diff",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "pr-review-assistant"
    }
  });
  if (!res.ok) throw new Error(`GitHub API returned HTTP ${res.status} for PR #${ref.number}`);
  return res.text();
}

// src/report.ts
var CHECKLIST = {
  "dependency-change": "Do the new or updated dependencies have a clear reason, a license you accept and an active maintainer?",
  "lockfile-without-manifest": "Is the lockfile-only change intentional?",
  "manifest-without-lockfile": "Was the lockfile regenerated and committed?",
  "missing-tests": "Is the changed behavior covered by tests, here or elsewhere?",
  "ci-or-workflow-change": "Do workflow changes keep permissions minimal and avoid running untrusted PR code with secrets?",
  "possible-secret": "Is any flagged value a real credential? If so, rotate it, not just delete it.",
  "large-change": "Can the large files be reviewed in parts, or split into smaller PRs?",
  "binary-file": "Is each binary file expected, and where did it come from?"
};
var BASE_CHECKLIST = [
  "Does the PR description match what the diff does?",
  "Are error paths and edge cases handled in the changed code?",
  "Are names, comments and docs updated where behavior changed?"
];
var esc = (s) => s.replace(/\|/g, "\\|").replace(/`/g, "'");
function signalBlock(s) {
  const list = s.files.map((f) => `  - \`${esc(f)}\``).join("\n");
  return `- **${s.kind}**: ${s.message}
${list}`;
}
function renderSummary(a) {
  const out = [];
  out.push("# PR review assistant", "");
  out.push(
    `${a.totals.files} file(s) changed, +${a.totals.additions} / -${a.totals.deletions}. Signals below are hints from simple pattern checks, not conclusions.`,
    ""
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

// src/main.ts
async function run() {
  const token = process.env.INPUT_GITHUB_TOKEN ?? process.env.GITHUB_TOKEN ?? "";
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  let number = Number(process.env.PR_NUMBER ?? "");
  if (!number && process.env.GITHUB_EVENT_PATH) {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    number = event.pull_request?.number ?? event.number ?? 0;
  }
  if (!token) throw new Error("Missing github_token input.");
  if (!number) throw new Error("No pull request number found. Run this on pull_request events.");
  const diff = await fetchPrDiff({ repository, number }, token);
  const summary = renderSummary(analyzeDiff(diff));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  else process.stdout.write(summary + "\n");
}
run().catch((err) => {
  process.stderr.write(`pr-review-assistant: ${err instanceof Error ? err.message : String(err)}
`);
  process.exit(1);
});
