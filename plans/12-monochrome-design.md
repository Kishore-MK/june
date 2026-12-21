# 12 · Monochrome design (replaces the "soft social" pastel look)

The creator said the pastel UI "looks like AI slop" and asked for a monochromatic rebuild of every screen:
landing, dashboard, sign-in/up, the Claude connect page (/authorize) and the card.

## References (Pinterest via treg, 2026-12-21)

Local copies (scratchpad, this session): `/private/tmp/claude-501/s/790848829394/scratchpad/mono-ref/`

| File                                    | What to take from it                                                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `010.jpg` "Skillset – Course Dashboard" | **Primary dashboard reference.** Light grey page, white cards, ONE black hero stat card, big numerals, black bar chart with one grey bar, black pill segmented control (Day/Week/Month). |
| `004.jpg` "Tasker"                      | Stat row: label, big number, tiny delta; hairline dividers; ring chart in black.                                                                                                         |
| `000.jpg` "iDraft"                      | Black pill buttons, rounded white cards on grey, small black "tag" cards.                                                                                                                |
| `012.jpg` "Lunor"                       | Calm table/list rows, "Welcome back" header, black primary button.                                                                                                                       |
| `003.jpg` (dark dashboard)              | Dark-mode reference: near-black page, #151515 cards, white numerals.                                                                                                                     |
| `113.jpg` "Opal"                        | **Primary landing reference.** Huge tight grotesk headline, product object on white, generous whitespace.                                                                                |
| `103.jpg` "Authentik"                   | Black CTA, three-up feature row with small icons, "Get started today" block with a white form card.                                                                                      |
| `101.jpg` / `102.jpg`                   | Alternating white and black full-width sections; black card with white tiles.                                                                                                            |
| `209.jpg` "Threads insights"            | Phone screens: big numbers (81.4K), thin black bar charts, label/value lists. Use for phone mockups.                                                                                     |
| `207.jpg`                               | Oversized type + numerals ("12.03") used as graphic elements.                                                                                                                            |

## Tokens

All tokens are CSS custom properties in `app/globals.css`. Use only these names in new code:

| Token                                                         | Light                     | Dark                 | Use                                           |
| ------------------------------------------------------------- | ------------------------- | -------------------- | --------------------------------------------- |
| `--bg`                                                        | #f2f2f2                   | #0a0a0a              | page                                          |
| `--surface`                                                   | #ffffff                   | #151515              | cards                                         |
| `--surface-2`                                                 | #f7f7f7                   | #1b1b1b              | inset areas, inputs                           |
| `--fill`                                                      | #ebebeb                   | #232323              | chips, tracks, skeletons                      |
| `--line`                                                      | #e3e3e3                   | #2a2a2a              | 1px hairlines                                 |
| `--ink`                                                       | #0a0a0a                   | #f5f5f5              | text, icons                                   |
| `--ink-2`                                                     | #3a3a3a                   | #d4d4d4              | secondary text                                |
| `--muted`                                                     | #6b6b6b                   | #9a9a9a              | labels (meets 4.5:1 on surface)               |
| `--faint`                                                     | #a3a3a3                   | #5e5e5e              | decoration and disabled only, never body text |
| `--invert` / `--invert-ink` / `--invert-muted` / `--invert-2` | black / white / grey      | white / black / grey | the ONE inverted surface per screen           |
| `--radius-xl/lg/md/sm/pill`                                   | 28 / 20 / 14 / 10 / 999px |                      |                                               |
| `--shadow-pop`                                                |                           |                      | menus and popovers only; cards are flat       |
| `--font`                                                      | SF Pro / system grotesk   |                      | everything                                    |

The legacy names at the bottom of the `:root` block exist only so old pages keep rendering; delete them once
nothing references them. The card (`ui/`) and `/authorize` (`src/auth/page.ts`) cannot read globals.css:
copy the same values into their own CSS.

## Rules

1. **Grey scale only.** No hue, no gradients, no pastel tiles, no coloured status pills. Status is shown with
   weight, fill (black / grey / outline) and words.
2. **One black thing per view.** The hero stat card, the primary button and the active segment are `--invert`.
   Everything else is white on grey.
3. **Type does the work.** Display: 600 weight, letter-spacing −0.04em, sizes 56–112px on landing, 40–64px
   numerals on the dashboard (`font-variant-numeric: tabular-nums`). Labels: 13px, 500, `--muted`, sentence case.
   No ALL-CAPS eyebrow labels, no monospace in the creator UI.
4. **Flat cards.** `--surface` on `--bg`, radius 20–28px, no border in light mode (border `--line` in dark mode),
   no shadow. Padding 24px (20px on phones).
5. **Charts:** black bars/lines on a `--fill` track; highlight = black, rest = `--faint`. No legends when a label
   on the bar does the job.
6. **Icons:** inline SVG, 1.5px stroke, 20px, `currentColor`. No emoji anywhere in the UI.
7. **Buttons:** primary = black pill (`--invert`), 44px tall, 600 weight; secondary = `--surface` pill with a
   `--line` border; tertiary = text with an arrow `→`. Focus = 2px `--ink` outline.
8. **Motion:** 150–250ms `--ease` on hover/press only; respect `prefers-reduced-motion`.
9. **Copy:** plain, short, for creators. Never "AI-powered", "supercharge", "unlock", "seamless".
10. **Both themes and 390px phones** must look designed, not just "not broken". Check with screenshots.

## Not slop: things to avoid

Gradient blobs, glassmorphism, sparkles, sun or star mascots, three identical feature cards with emoji, tinted
"badge" pills, drop-shadowed cards everywhere, centred text walls, decorative mono labels like `01 / CONNECT`.
