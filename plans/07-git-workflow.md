# 07 · Git workflow: branches, commits, PRs, releases (never broken)

## Branches

- **`main`:** production. Vercel production deploys from it at june.kishrex.com. **Nobody pushes or merges into main directly.** It changes only through a **release PR from `dev`**.
- **`dev`:** integration, and the repo's default branch. Every feature lands here first by PR. Vercel preview deploys from it.
- **Feature branches** are cut from the latest `dev` and merged back into `dev` by PR:
  - `feat/<scope>-<short-slug>`: a new capability, e.g. `feat/auth-oauth-server`
  - `fix/<scope>-<slug>`: a bug fix
  - `chore/<slug>`, `docs/<slug>`, `refactor/<slug>`, `test/<slug>`, `ci/<slug>`, `build/<slug>`
- One feature per branch. Keep branches short-lived (hours, not days). Before opening a PR, rebase on `dev` (`git fetch origin && git rebase origin/dev`).
- Agents work in **git worktrees** (`.worktrees/<branch>`, gitignored), one per branch, so parallel work never collides.

## Commits: Conventional Commits 1.0.0

Format (https://www.conventionalcommits.org/en/v1.0.0/):

```
<type>(<scope>)!: <description>

<body: what and why, wrapped at ~72 columns>

<footers>
```

- **Types:** `feat` (new feature, a minor bump) and `fix` (bug fix, a patch bump) come from the spec. `build`, `chore`, `ci`, `docs`, `style`, `refactor`, `perf`, `test` and `revert` follow commitlint's conventional config and the Angular convention.
- **Scopes:** `auth`, `monid`, `tools`, `learn`, `card`, `ui`, `db`, `landing`, `mcp`, `ci`, `deps`, `release`, `plans`.
- **Description:** imperative, lowercase, no trailing period, ≤ 72 characters. For example: `feat(tools): add june_today context bundle`.
- **Breaking change:** `!` after the type/scope, and/or a `BREAKING CHANGE: <what>` footer.
- **Footers:**
  - `Refs: plans/03-tools-and-ui.md` (or issue numbers).
  - Commits made with Claude end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Enforcement:** `.githooks/commit-msg` checks the subject. Enable it with `git config core.hooksPath .githooks`.
- Commit early, in small logical steps. Never commit `.env*`, keys, tokens or real personal data in fixtures.

## Pull requests

- **Base:** `dev` (always), except release PRs.
- **Title:** a Conventional Commit, the same format as above. CI checks it. Squash-merging makes the title the commit on `dev`.
- **Description:** use `.github/pull_request_template.md`, which has Summary, Why, Changes, How to test (exact commands), Screenshots/output, Checklist and Refs (based on GitHub's "Helping others review your changes": small focused PRs, context, and how to test). PRs opened by Claude end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Size:** one concern per PR. Mention any file outside your workstream's ownership in the description.
- **CI must be green:** PR-title check, lint (Biome), build, typecheck and tests against Postgres.
- **Review:** the orchestrator reviews every PR (a code-review pass for correctness and plan conformance) before merging.
- **Merge:** **squash merge** into `dev`; the branch is deleted on merge (repo setting).

## Releases

- When `dev` is green and verified on the preview deployment, open a **release PR `dev` → `main`**.
  - Title: `chore(release): vX.Y.Z` (SemVer: `feat` raises the minor version, `fix` the patch).
  - Body: the changelog, grouped as Features / Fixes / Other from the squashed commit titles.
- Merge it with a **merge commit**, not a squash, so `main` and `dev` keep the same history. Then tag `vX.Y.Z` on `main`.
- Hotfix: a `fix/…` branch from `dev`, a PR into `dev`, then a release PR. We never branch from `main` to patch it.

## Enforcement (GitHub free plan, private repo)

- GitHub refuses branch protection and rulesets on this private repo without Pro: "Upgrade to GitHub Pro or make this repository public" (API 403, checked 2026-12-20). So:
  - `.githooks/pre-push` blocks every push to `main`.
  - CI fails any PR into `main` whose head isn't `dev`.
  - The default branch is `dev`, so `gh pr create` targets `dev` automatically.
  - These rules are in `AGENTS.md`, which every agent reads first.
