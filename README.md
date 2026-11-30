# pr-review-assistant

A GitHub Action that reads a pull request diff and writes a changed-files summary plus a review checklist to the job summary. It points out things worth a second look (dependency changes, modified source files with no test files in the diff, workflow changes, credential-like strings, binary files) and words them as signals, not conclusions.

It is read-only by design. It never approves, merges, comments fixes or modifies a PR, and it never checks out or runs PR code. It makes one `GET` to the GitHub API for the diff text and parses that text.

## Install

```sh
npm ci
npm run build
```

Node 20 or newer. Dependencies are pinned by `package-lock.json`.

## Use as an Action

See `.github/workflows/example-usage.yml.disabled` for a template. The `uses:` line there is a placeholder: this repo has not been published, so there is no real reference yet. The job needs only `contents: read` and `pull-requests: read`, and should not use a checkout step.

## Run locally on a diff file

```sh
npm run demo        # node dist/cli.mjs fixtures/mixed.diff
```

Real output of that command (generated in this repo):

````markdown

# PR review assistant

4 file(s) changed, +4 / -1. Signals below are hints from simple pattern checks, not conclusions.

## Changed files

| File | Status | + | - |
| --- | --- | ---: | ---: |
| `package.json` | modified | 1 | 0 |
| `src/server.ts` | modified | 2 | 1 |
| `.github/workflows/ci.yml` | modified | 1 | 0 |
| `assets/logo.png` | added (binary) | 0 | 0 |

## Signals

- **dependency-change**: Dependency declarations may have changed. Worth checking that new packages are needed, maintained and pinned as expected.
  - `package.json`
- **manifest-without-lockfile**: A manifest changed without a matching lockfile change in this diff. The lockfile may be out of date.
  - `package.json`
- **missing-tests**: Source files were modified and no test files appear in this diff. Tests may exist elsewhere, or may be missing.
  - `src/server.ts`
- **ci-or-workflow-change**: CI or workflow files changed. These can alter permissions or what runs on pushes and PRs.
  - `.github/workflows/ci.yml`
- **possible-secret**: Added lines resemble credentials or private keys. This is a pattern match and may be a false positive.
  - `src/server.ts`
- **binary-file**: Binary files cannot be reviewed from the diff.
  - `assets/logo.png`

## Review checklist

- [ ] Do the new or updated dependencies have a clear reason, a license you accept and an active maintainer?
- [ ] Was the lockfile regenerated and committed?
- [ ] Is the changed behavior covered by tests, here or elsewhere?
- [ ] Do workflow changes keep permissions minimal and avoid running untrusted PR code with secrets?
- [ ] Is any flagged value a real credential? If so, rotate it, not just delete it.
- [ ] Is each binary file expected, and where did it come from?
- [ ] Does the PR description match what the diff does?
- [ ] Are error paths and edge cases handled in the changed code?
- [ ] Are names, comments and docs updated where behavior changed?

_This tool only reads the diff. It does not approve, merge, fix or run PR code._

````

## Signals

| Signal | Raised when |
| --- | --- |
| dependency-change | A manifest (package.json, requirements.txt, go.mod, ...) has added dependency lines |
| manifest-without-lockfile / lockfile-without-manifest | Only one of the two changed |
| missing-tests | Source files were modified and no test file is in the diff |
| ci-or-workflow-change | `.github/workflows/*` or `action.yml` changed |
| possible-secret | Added lines match credential-like patterns |
| large-change | A non-lockfile file has 400+ changed lines |
| binary-file | A binary file is in the diff |

These are regex and path heuristics. Expect false positives and false negatives.

## Tests

```sh
npm run lint && npm run typecheck && npm test
```

12 tests run on fixture diffs in `fixtures/` (success, failure and edge cases, including an empty diff). No network, tokens or accounts needed.

## Tested only with mocks

- The GitHub API client (`src/github.ts`) is tested with an injected fake `fetch`. It has not been run against the real API.
- `src/main.ts` (the Action entrypoint) was only run without a token, to confirm it exits with an error. It has not run on a real GitHub runner, so the `$GITHUB_STEP_SUMMARY` write is untested end to end.

## Limitations

- Large PRs: the diff media type may be truncated by GitHub for very big PRs. This is not handled.
- Test detection is by file name and folder only. A modified source file with tests elsewhere in the repo still gets the signal.
- Language coverage for source files is a fixed extension list.
- No comments are posted on the PR; output goes only to the step summary.
- `dist/` is committed because Actions run from it.

## License

MIT, see `LICENSE`.
