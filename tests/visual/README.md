# Visual harness for the June card

See the card the way Claude shows it: in a real browser, inside a sandboxed iframe on another
origin, talking to a real MCP Apps host bridge (`AppBridge` from
`@modelcontextprotocol/ext-apps/app-bridge`). Then take screenshots and check what each tap sends.

## Run it (one command)

```bash
tests/visual/run.sh
```

Screenshots and `report.json` go to `tests/visual/out/` (git-ignored). Everything runs in Docker:
the card and the harness are built with `scripts/dc`, and the screenshots are taken in
`mcr.microsoft.com/playwright:v1.66.1-noble`. The script installs the matching `playwright`
package into a Docker volume (`june-playwright`) on the first run, so it adds no devDependency.

Options:

| Command                             | What it does                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| `OUT=/some/dir tests/visual/run.sh` | Writes the screenshots somewhere else                                                  |
| `ONLY=dark-390 tests/visual/run.sh` | Saves only the shots whose name contains `dark-390` (all checks still run)             |
| `FLOWS=formats tests/visual/run.sh` | Runs only these flows: `interactions`, `reel`, `profile`, `formats`, `stills`          |
| `tests/visual/run.sh serve`         | Builds, then serves the harness on <http://localhost:8080> for clicking around by hand |

The command exits non-zero when a check fails, and prints each failed check.

## What it does

- `host/index.html` + `host/main.ts`: the host page. It loads `sandbox.html` from
  `http://127.0.0.1:8080` (a different origin from the host's `http://localhost:8080`), connects an
  `AppBridge`, sends `ui/initialize` host context (theme, `displayMode: "inline"`, width, Claude-like
  style variables and an Anthropic Sans `@font-face` that doesn't load, so you also see the system
  font fallback), then `tool-input` and `tool-result` with realistic `CardMeta`
  (`host/fixtures.ts`). It answers `tools/call` for `june_mark` and `june_remember`, resizes the
  iframe on `ui/notifications/size-changed`, and logs `ui/message`, `ui/open-link`,
  `ui/update-model-context` and `tools/call` below the card.
- `host/sandbox.html` + `host/sandbox.ts`: the sandbox proxy. It writes the card HTML into an inner
  iframe and relays messages, as Claude's sandbox does.
- `serve.mjs`: serves both origins and puts the CSP header that the MCP Apps spec builds from the
  card's `_meta.ui.csp` on the sandbox page. Only `https://assets.claude.ai` is allowed, and there is
  no `unsafe-eval`.
- `shoot.mjs`: the Playwright script. Every screenshot is cropped to the card iframe, so no
  harness chrome or log lines show. It takes these screenshots:
  - 390 and 720 px, light and dark (plus 360 px stills, the width of Claude on a phone);
  - the default card, then after the Instagram tab, Copy for Instagram, Open in X, Keep it on
    the rule (saving and kept), ArrowRight in the deck, Spicier (rewriting shimmer), Skip
    (mid fly-out and after, with the toast), and the all-clear state;
  - the copy fallback box;
  - no rule, long text, the waiting skeleton, the streaming preview, an error result;
  - the card with no host style variables, and with reduced motion.

  It also checks:
  - Open in X opens the X intent with the exact post text, and Copy for Instagram opens
    `https://www.instagram.com/` only after the copy worked;
  - the deck shows 3 slides and "1 of 3", ArrowRight moves it, and Skip leaves 2 slides and a toast;
  - Spicier asks Claude for only the rewritten idea, and "Get 3 new ideas" sends `ui/message`;
  - Copy, Post and Skip call `june_mark`, Keep it calls `june_remember`, and taps update the model
    context;
  - every visible button is at least 44 px;
  - the card has no inner vertical or horizontal scrollbar;
  - there are no console errors and no CSP violations.

Query params, for `serve` mode: `theme=light|dark`, `w=<px>`,
`scenario=rule|norule|long|loading|waiting|error`, `vars=claude|none`, `mobile=1`.

## Limits

- It's Chromium on Linux, so system fonts look different from macOS, iOS and Windows.
- Claude's real style variables, fonts and CSP are approximated here. Check the final look in
  Claude itself.

Refs: ext-apps `examples/basic-host` (`implementation.ts`, `sandbox.ts`, `serve.ts`) and
`specification/2026-01-26/apps.mdx` (sandbox proxy, CSP construction, size-changed).
