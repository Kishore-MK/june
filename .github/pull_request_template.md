<!--
PR title = Conventional Commit: type(scope): summary   e.g. feat(tools): add june_today context bundle
Base branch = dev. Only release PRs (dev → main) target main, titled: chore(release): vX.Y.Z
-->

## Summary

<!-- One or two sentences: what this PR does. -->

## Why

<!-- The problem or goal. Link the plan section, e.g. plans/03-tools-and-ui.md#june_today -->

## Changes

-

## How to test

<!-- Exact commands (they run in Docker via scripts/dc) and what you should see. -->
```bash
scripts/dc npm run check
```

## Screenshots / output

<!-- For UI or tool-result changes. Delete if not relevant. -->

## Checklist

- [ ] Title follows Conventional Commits and the base branch is `dev`
- [ ] `scripts/dc npm run check` passes (lint, typecheck, tests)
- [ ] Only files owned by this workstream changed (or the overlap is explained above)
- [ ] No secrets, keys or tokens in code, logs, fixtures or tool results
- [ ] Plans/docs updated if behaviour or contracts changed

## Refs

<!-- Refs: plans/…, issues, upstream docs used -->
