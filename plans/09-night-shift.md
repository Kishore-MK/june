# 09 · Night Shift (WeMakeDevs): proposal, waiting for the owner's decision

## Constraints from the rules (scratchpad copy of the official pages, read 2026-12-20)

- "Pick a boring developer chore, and build AI agents that do it overnight without you."
- Scoring (100 points):
  - 25: Tirion and SonarQube. "Tirion is central to how the project was built" and the quality gate passes on real code.
  - 25: Omega. Roles, handoffs, no finished work repeated after a restart, and a long unattended run with a readable log.
  - 20: the tools working together.
  - 20: "The chore is a real one, and the work your agents do can be trusted."
  - 10: the demo, 3 minutes or less.
- Deliverables:
  - a public repo started during the hackathon;
  - a passing SonarQube Cloud gate;
  - `runs/` with a log of at least 6 unattended hours;
  - a pull-the-plug test;
  - the video and the feedback form.
- Due Dec 23, 11:59 PM IST.

## Why June itself can't be the entry

- June's agent loop runs inside the creator's Claude, not on Omega.
- June is built with Claude Code, not Tirion.
- Writing creator posts isn't a developer chore.
- The June repo is private.

## Proposal: "June Night Shift", June's overnight crew for build-in-public developers

- **The chore:** keep the changelog, release notes and docs in sync with what shipped today, then draft "here's what I shipped" posts. Release notes and doc upkeep are real, recurring developer chores, and the hackathon itself lists keeping docs up to date.
- **The Omega agent team:**
  - **Scout:** reads the day's merged PRs, releases and CI results.
  - **Scribe:** updates CHANGELOG.md and the affected docs, then opens a PR.
  - **Checker:** runs Tirion headless, `tirion -p … --prompt-permission-mode fail-on-ask`, with SonarQube (Vortex) on the PR and fixes what it finds.
  - **Herald:** drafts tomorrow's X/IG posts in the June voice and writes the **morning report**.
- **Durability:**
  - Omega's crash-safe workflow (cookbook 39): checkpoints plus a tool journal, with idempotency keys on side effects.
  - The nightly scheduled agent (cookbook 41): `omega durable-task due-run` plus `omega worker`.
- **Built with Tirion** from the first commit. The demo shows Tirion building it with SonarQube checks.
- **Its own public repo**, separate from June's private one. It can link to June: the morning report can show up as a June card in Claude.
- **Timeline:** start Mon Dec 21 after the Burn The Chat submission, run it unattended Tue night, submit Wed Dec 23.
