# Contributing

1. `npm ci`
2. Change code in `src/`, add or update tests in `test/` and fixture diffs in `fixtures/`.
3. Run `npm run lint && npm run typecheck && npm test`.
4. Run `npm run build` and commit the updated `dist/` (the Action runs from `dist/`; CI fails if it is stale).

Rules for this project:

- Never add code that approves, merges, comments-as-fix or modifies a PR.
- Never execute, import or `eval` content from a PR. Only read the diff text.
- Signal wording must stay tentative ("may", "could", "resembles"). No verdicts.
- Tests must not need network, tokens or accounts.
