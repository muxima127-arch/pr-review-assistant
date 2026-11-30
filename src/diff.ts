import type { ChangedFile } from "./types.js";

/**
 * Parses a unified diff (as produced by `git diff` or the GitHub
 * `application/vnd.github.diff` media type). Text only: nothing is executed.
 */
export function parseDiff(diff: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  let cur: ChangedFile | null = null;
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
        binary: false,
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
