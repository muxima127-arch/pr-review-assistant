export type FileStatus = "added" | "modified" | "deleted" | "renamed";

export interface ChangedFile {
  path: string;
  oldPath?: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  /** Added lines only (without the leading "+"). Used for content signals. */
  addedLines: string[];
  binary: boolean;
}

export type SignalKind =
  | "dependency-change"
  | "lockfile-without-manifest"
  | "manifest-without-lockfile"
  | "missing-tests"
  | "ci-or-workflow-change"
  | "possible-secret"
  | "large-change"
  | "binary-file";

export interface Signal {
  kind: SignalKind;
  /** Wording is always tentative: a signal, not a verdict. */
  message: string;
  files: string[];
}

export interface Analysis {
  files: ChangedFile[];
  totals: { files: number; additions: number; deletions: number };
  signals: Signal[];
}
