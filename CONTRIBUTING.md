# Contributing to June

The full rules are in [`plans/07-git-workflow.md`](plans/07-git-workflow.md). The short version:

1. `git config core.hooksPath .githooks` once per clone (blocks pushes to `main`, checks commit messages).
2. Branch from `dev`: `git switch -c feat/<scope>-<slug> origin/dev`.
3. Commit with Conventional Commits: `feat(tools): add june_today context bundle`.
4. Run `scripts/dc npm run check` (everything runs in Docker).
5. Open a PR into `dev` with a Conventional Commit title and the PR template filled in. Squash-merge when CI is green.
6. Releases: PR `dev` → `main` titled `chore(release): vX.Y.Z`, merged with a merge commit, then tag.
