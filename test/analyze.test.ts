import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeDiff } from "../src/analyze.js";
import { parseDiff } from "../src/diff.js";
import { fetchPrDiff, type FetchLike } from "../src/github.js";
import { renderSummary } from "../src/report.js";

const fx = (n: string): string => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), "utf8");
const kinds = (d: string): string[] => analyzeDiff(d).signals.map((s) => s.kind);

describe("parseDiff", () => {
  it("counts additions, deletions and statuses", () => {
    const files = parseDiff(fx("mixed.diff"));
    expect(files.map((f) => f.path)).toEqual(["package.json", "src/server.ts", ".github/workflows/ci.yml", "assets/logo.png"]);
    const server = files[1]!;
    expect(server.additions).toBe(2);
    expect(server.deletions).toBe(1);
    expect(files[3]).toMatchObject({ status: "added", binary: true });
  });

  it("detects renames", () => {
    const [lock, renamed] = parseDiff(fx("lockfile-only.diff"));
    expect(lock!.path).toBe("package-lock.json");
    expect(renamed).toMatchObject({ status: "renamed", oldPath: "old/name.ts", path: "new/name.ts" });
  });

  it("returns nothing for an empty diff (edge case)", () => {
    expect(parseDiff("")).toEqual([]);
    expect(analyzeDiff("").signals).toEqual([]);
  });
});

describe("signals", () => {
  it("flags dependency, missing tests, CI, secret and binary on the mixed fixture", () => {
    expect(kinds(fx("mixed.diff"))).toEqual([
      "dependency-change",
      "manifest-without-lockfile",
      "missing-tests",
      "ci-or-workflow-change",
      "possible-secret",
      "binary-file",
    ]);
  });

  it("does not flag missing tests when a test file is touched (success path)", () => {
    const k = kinds(fx("deps-and-tests.diff"));
    expect(k).toContain("dependency-change");
    expect(k).not.toContain("missing-tests");
  });

  it("flags a lockfile-only change", () => {
    expect(kinds(fx("lockfile-only.diff"))).toEqual(["lockfile-without-manifest"]);
  });

  it("ignores package.json edits that do not touch dependency lines", () => {
    const d = `diff --git a/package.json b/package.json
--- a/package.json
+++ b/package.json
@@ -1,2 +1,2 @@
-  "description": "old",
+  "description": "new text here",
`;
    expect(kinds(d)).not.toContain("dependency-change");
  });

  it("uses tentative wording, never definitive claims", () => {
    for (const s of analyzeDiff(fx("mixed.diff")).signals) {
      expect(s.message).toMatch(/may|could|can|resemble|cannot|Worth/);
    }
  });
});

describe("renderSummary", () => {
  it("renders totals, a files table, signals and a checklist", () => {
    const md = renderSummary(analyzeDiff(fx("mixed.diff")));
    expect(md).toContain("4 file(s) changed");
    expect(md).toContain("| `src/server.ts` | modified | 2 | 1 |");
    expect(md).toContain("- [ ] Is each binary file expected");
    expect(md).toContain("does not approve, merge, fix or run PR code");
  });

  it("states that no signals does not mean the PR is fine", () => {
    expect(renderSummary(analyzeDiff(""))).toContain("does not mean the PR is fine");
  });
});

describe("fetchPrDiff (mocked, no network)", () => {
  it("sends one read-only GET and returns the body", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const fake: FetchLike = async (url, init) => {
      calls.push({ url, method: init.method });
      return { ok: true, status: 200, text: async () => "diff text" };
    };
    await expect(fetchPrDiff({ repository: "o/r", number: 7 }, "t", fake)).resolves.toBe("diff text");
    expect(calls).toEqual([{ url: "https://api.github.com/repos/o/r/pulls/7", method: "GET" }]);
  });

  it("fails on HTTP errors and invalid input", async () => {
    const bad: FetchLike = async () => ({ ok: false, status: 404, text: async () => "" });
    await expect(fetchPrDiff({ repository: "o/r", number: 7 }, "t", bad)).rejects.toThrow("HTTP 404");
    await expect(fetchPrDiff({ repository: "../x", number: 7 }, "t", bad)).rejects.toThrow("Invalid repository");
    await expect(fetchPrDiff({ repository: "o/r", number: 0 }, "t", bad)).rejects.toThrow("Invalid PR number");
  });
});
