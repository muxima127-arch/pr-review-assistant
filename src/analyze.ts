import { parseDiff } from "./diff.js";
import type { Analysis, ChangedFile, Signal } from "./types.js";

const MANIFESTS = [
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "Pipfile",
  "go.mod",
  "Cargo.toml",
  "Gemfile",
  "pom.xml",
  "build.gradle",
  "composer.json",
];
const LOCKFILES = [
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "poetry.lock",
  "Pipfile.lock",
  "go.sum",
  "Cargo.lock",
  "Gemfile.lock",
  "composer.lock",
];

const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|rb|java|kt|php|c|cc|cpp|cs|swift)$/;
const TEST_PATH =
  /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;
const SECRET_LINE =
  /(AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|(api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{12,}["'])/i;

const LARGE_CHANGE_LINES = 400;

const base = (p: string): string => p.split("/").pop() ?? p;
export const isTestFile = (p: string): boolean => TEST_PATH.test(p);
export const isSourceFile = (p: string): boolean => SOURCE_EXT.test(p) && !isTestFile(p);

/** Added dependency-like lines in a manifest, for a rough count. */
function dependencyLinesTouched(f: ChangedFile): number {
  const name = base(f.path);
  if (name === "package.json") {
    const META = new Set(["name", "version", "description", "main", "module", "type", "license", "author", "homepage"]);
    return f.addedLines.filter((l) => {
      const m = /^\s*"([^"]+)"\s*:\s*"[~^<>=*\w.\-:/@]+",?\s*$/.exec(l);
      return m !== null && !META.has(m[1] ?? "");
    }).length;
  }
  return f.addedLines.filter((l) => l.trim() !== "" && !l.trim().startsWith("#")).length;
}

export function analyzeFiles(files: ChangedFile[]): Analysis {
  const signals: Signal[] = [];

  const manifests = files.filter((f) => MANIFESTS.includes(base(f.path)));
  const lockfiles = files.filter((f) => LOCKFILES.includes(base(f.path)));

  // Dependency changes. package.json edits that only touch scripts/metadata are noisy,
  // so look at added lines that resemble "name": "version".
  const depManifests = manifests.filter((f) => dependencyLinesTouched(f) > 0);
  if (depManifests.length > 0) {
    signals.push({
      kind: "dependency-change",
      message:
        "Dependency declarations may have changed. Worth checking that new packages are needed, maintained and pinned as expected.",
      files: depManifests.map((f) => f.path),
    });
  }

  for (const lock of lockfiles) {
    const dir = lock.path.includes("/") ? lock.path.slice(0, lock.path.lastIndexOf("/") + 1) : "";
    const hasManifest = manifests.some((m) => m.path.startsWith(dir));
    if (!hasManifest) {
      signals.push({
        kind: "lockfile-without-manifest",
        message:
          "A lockfile changed but no manifest in the same folder did. This could be a transitive update or an unintended refresh.",
        files: [lock.path],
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
        files: [m.path],
      });
    }
  }

  // Modified source files with no test file touched anywhere in the PR.
  const touchedTests = files.filter((f) => isTestFile(f.path) && f.status !== "deleted");
  const modifiedSource = files.filter((f) => f.status === "modified" && isSourceFile(f.path));
  if (modifiedSource.length > 0 && touchedTests.length === 0) {
    signals.push({
      kind: "missing-tests",
      message:
        "Source files were modified and no test files appear in this diff. Tests may exist elsewhere, or may be missing.",
      files: modifiedSource.map((f) => f.path),
    });
  }

  const ci = files.filter((f) => /^\.github\/workflows\//.test(f.path) || f.path === "action.yml");
  if (ci.length > 0) {
    signals.push({
      kind: "ci-or-workflow-change",
      message: "CI or workflow files changed. These can alter permissions or what runs on pushes and PRs.",
      files: ci.map((f) => f.path),
    });
  }

  const secretFiles = files.filter((f) => f.addedLines.some((l) => SECRET_LINE.test(l)));
  if (secretFiles.length > 0) {
    signals.push({
      kind: "possible-secret",
      message: "Added lines resemble credentials or private keys. This is a pattern match and may be a false positive.",
      files: secretFiles.map((f) => f.path),
    });
  }

  const large = files.filter((f) => f.additions + f.deletions >= LARGE_CHANGE_LINES && !LOCKFILES.includes(base(f.path)));
  if (large.length > 0) {
    signals.push({
      kind: "large-change",
      message: `Files with ${LARGE_CHANGE_LINES}+ changed lines may be hard to review in one pass.`,
      files: large.map((f) => f.path),
    });
  }

  const binaries = files.filter((f) => f.binary);
  if (binaries.length > 0) {
    signals.push({
      kind: "binary-file",
      message: "Binary files cannot be reviewed from the diff.",
      files: binaries.map((f) => f.path),
    });
  }

  return {
    files,
    totals: {
      files: files.length,
      additions: files.reduce((n, f) => n + f.additions, 0),
      deletions: files.reduce((n, f) => n + f.deletions, 0),
    },
    signals,
  };
}

export function analyzeDiff(diff: string): Analysis {
  return analyzeFiles(parseDiff(diff));
}
