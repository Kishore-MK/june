/**
 * Server-rendered HTML for /authorize: the only screen a creator sees. No client JavaScript;
 * a plain form POST. Every dynamic value goes through esc(). The Monid key is never echoed back.
 * Style: "soft social" (plans: design tokens in the experience spec). System fonts, inline SVG.
 */
import { createHash } from "node:crypto";

export function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const MONID_SIGNUP_URL = "https://app.monid.ai";
/** Monid's API-key quickstart, rendered page (source: plans/research/07-monid-names.md). */
const MONID_KEY_GUIDE_URL = "https://monid.ai/docs/guide/quickstart-api";

const CSS = `
:root{color-scheme:light dark;
--canvas:linear-gradient(160deg,#FFF3EC 0%,#F7F0FF 52%,#EEF5FF 100%);
--surface:#fff;--ink:#17151F;--soft:#6E6A7C;--field:#F4F2F8;--field-on:#fff;--ring:rgba(255,94,138,.25);
--focus:#FF6F7D;--link:#C2410C;--pill:#17151F;--pill-ink:#fff;--err:#B42318;--err-bg:#FFEDEB;
--warn:#8A5300;--warn-bg:#FFF4D6;--info:#5B45C9;--info-bg:#EEE9FF;
--shadow:0 1px 2px rgba(40,30,80,.04),0 12px 32px -8px rgba(80,60,140,.14);
--sun:linear-gradient(135deg,#FF8A4C,#FF5E8A);--ease:cubic-bezier(.2,.8,.2,1);--pop:cubic-bezier(.34,1.56,.64,1)}
@media (prefers-color-scheme:dark){:root{
--canvas:linear-gradient(160deg,#1E1826 0%,#191A2B 55%,#141B2A 100%);
--surface:#24212F;--ink:#F5F3FA;--soft:#A7A2B8;--field:#1B1925;--field-on:#1B1925;--ring:rgba(255,94,138,.32);
--link:#FFA27A;--pill:#F5F3FA;--pill-ink:#17151F;--err:#FFB4AB;--err-bg:rgba(255,99,88,.16);
--warn:#F5D58A;--warn-bg:rgba(255,190,60,.14);--info:#CFC4FF;--info-bg:rgba(91,69,201,.24);
--shadow:0 1px 2px rgba(0,0,0,.3),0 18px 40px -14px rgba(0,0,0,.6)}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100dvh;background:var(--canvas);color:var(--ink);
font:16px/1.5 ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
-webkit-font-smoothing:antialiased}
main{width:100%;max-width:420px;margin:0 auto;padding:32px 18px 28px}
.top{text-align:center;margin:0 0 22px}
.sun{display:grid;place-items:center;width:64px;height:64px;margin:0 auto 16px;border-radius:50%;background:var(--sun);
box-shadow:0 12px 28px -10px rgba(255,94,138,.6);animation:pop .6s var(--pop) both}
.sun svg{width:36px;height:36px}
h1{margin:0 0 6px;font-size:26px;line-height:1.2;font-weight:700;letter-spacing:-.02em;animation:rise .42s var(--ease) .07s both}
.lede{margin:0;color:var(--soft);font-size:15.5px;animation:rise .42s var(--ease) .14s both}
.card{background:var(--surface);border-radius:24px;padding:22px 20px 20px;box-shadow:var(--shadow);animation:rise .42s var(--ease) .21s both}
.via{margin:0 0 18px;padding:10px 14px;border-radius:16px;background:var(--info-bg);color:var(--info);font-size:13.5px;line-height:1.45}
.via strong{font-weight:700;word-break:break-word}
.alert,.warn{display:flex;gap:10px;margin:0 0 18px;padding:12px 14px;border-radius:16px;font-size:15px;line-height:1.4}
.alert{background:var(--err-bg);color:var(--err);font-weight:600;animation:nudge .42s var(--pop) both}
.warn{background:var(--warn-bg);color:var(--warn);font-size:14px}
.alert span,.warn span{flex:none;font-size:18px;line-height:1.1}
form{margin:0}
.field{margin:0 0 18px}
label,legend{display:block;margin:0 0 8px;padding:0;font-size:15px;font-weight:600}
legend span{font-weight:400;color:var(--soft)}
input{width:100%;height:56px;padding:0 16px;border:2px solid transparent;border-radius:16px;background:var(--field);
color:var(--ink);font:inherit;font-size:16px;outline:none;-webkit-appearance:none;appearance:none;
transition:border-color .24s var(--ease),box-shadow .24s var(--ease),background-color .24s var(--ease)}
input::placeholder{color:var(--soft);opacity:.85;letter-spacing:normal}
input:focus{background:var(--field-on);border-color:var(--focus);box-shadow:0 0 0 4px var(--ring)}
input[aria-invalid=true]{border-color:var(--err);background:var(--err-bg)}
.key input{letter-spacing:.06em}
.msg,.hint{margin:8px 2px 0;font-size:14px;line-height:1.4}
.msg{color:var(--err);font-weight:600}
.hint{color:var(--soft)}
details{margin:10px 0 0}
summary{display:inline-flex;align-items:center;gap:6px;min-height:36px;color:var(--link);font-size:15px;font-weight:600;
cursor:pointer;list-style:none;border-radius:999px;outline:none}
summary::-webkit-details-marker{display:none}
summary:focus-visible{box-shadow:0 0 0 4px var(--ring)}
summary i{font-style:normal;display:inline-block;transition:transform .24s var(--ease)}
details[open] summary i{transform:rotate(90deg)}
.steps{list-style:none;margin:6px 0 0;padding:14px;border-radius:18px;background:var(--field);display:grid;gap:10px;
font-size:14.5px;line-height:1.45;animation:rise .32s var(--ease) both}
.steps li{display:flex;gap:10px;align-items:flex-start}
.steps b{flex:none;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--sun);
color:#fff;font-size:12.5px;font-weight:700}
.steps a,.guide{color:var(--link);font-weight:600;text-underline-offset:3px}
.steps em{font-style:normal;color:var(--soft)}
.guide{display:inline-block;margin:10px 2px 0;font-size:14px}
fieldset{margin:0;padding:0;border:0;min-width:0}
.handles{display:grid;gap:10px}
.handles .field{margin:0}
.at{position:relative}
.at>span{position:absolute;left:17px;top:50%;transform:translateY(-50%);color:var(--soft);font-weight:600;pointer-events:none}
.at input{padding-left:38px;padding-right:50px}
.at svg{position:absolute;right:16px;top:50%;width:20px;height:20px;transform:translateY(-50%);color:var(--soft);pointer-events:none}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}
button{display:block;width:100%;height:58px;margin-top:22px;border:0;border-radius:999px;background:var(--pill);color:var(--pill-ink);
font:inherit;font-size:17px;font-weight:700;letter-spacing:-.01em;cursor:pointer;box-shadow:0 12px 24px -12px rgba(23,21,31,.55);
transition:transform .12s var(--ease),box-shadow .24s var(--ease)}
button:hover{transform:translateY(-1px)}
button:active{transform:scale(.96)}
button:focus-visible{outline:none;box-shadow:0 0 0 4px var(--ring)}
.fine{margin:14px 0 0;text-align:center;font-size:13px;line-height:1.45;color:var(--soft)}
.next{margin:0;font-size:15px;font-weight:600}
footer{margin-top:18px;font-size:13px;color:var(--soft);text-align:center}
@keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes pop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
@keyframes nudge{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@media (min-width:480px){main{padding-top:56px}.card{padding:26px 26px 22px}}
@media (prefers-reduced-motion:reduce){.sun,h1,.lede,.card,.alert,.steps{animation:fade .15s linear both}
*{transition-duration:.15s!important}summary i{transition:none}button:hover,button:active{transform:none}}
`.trim();

const CSS_HASH = createHash("sha256").update(CSS, "utf8").digest("base64");

/** June's sun: a white rising sun in the brand-gradient circle. Decorative. */
const SUN = `<div class="sun" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><path d="M15 31a9 9 0 0 1 18 0z" fill="#fff"/><g stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"><path d="M10 35h28M24 14v4M12.7 19.7l2.8 2.8M35.3 19.7l-2.8 2.8"/></g></svg></div>`;

const X_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z"/></svg>`;

const IG_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5.5"/><circle cx="12" cy="12" r="4.2"/></g><circle cx="17.4" cy="6.6" r="1.3" fill="currentColor"/></svg>`;

/**
 * Security headers for every /authorize page. form-action must allow the client's redirect
 * origin too, because browsers apply it to the redirect that follows the form POST.
 */
export function pageHeaders(redirectOrigin?: string): Record<string, string> {
  const formAction = ["'self'", redirectOrigin].filter(Boolean).join(" ");
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": [
      "default-src 'none'",
      `style-src 'sha256-${CSS_HASH}'`,
      `form-action ${formAction}`,
      "frame-ancestors 'none'",
      "base-uri 'none'",
    ].join("; "),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
}

/** top: the heading block above the card (already escaped). card: the card body (already escaped). */
function shell(title: string, top: string, card: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#FFF3EC" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1E1826" media="(prefers-color-scheme: dark)">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<div class="top">
${SUN}
${top}
</div>
<div class="card">
${card}
</div>
<footer>June · your posting buddy inside Claude</footer>
</main>
</body>
</html>`;
}

export interface FormErrors {
  form?: string;
  key?: string;
  handles?: string;
  x?: string;
  ig?: string;
}

export interface FormView {
  /** Display name the client registered (self-asserted, so shown next to the redirect host). */
  clientName: string;
  /** Host the creator returns to after connecting, e.g. claude.ai. */
  redirectHost: string;
  /** True when every registered redirect is a localhost address (MCP: warn the person). */
  loopbackOnly: boolean;
  tx: string;
  values?: { x?: string; ig?: string };
  errors?: FormErrors;
  /** True when we cleared a pasted key because of another error. */
  keyCleared?: boolean;
}

function fieldError(id: string, message?: string): string {
  return message ? `<p class="msg" id="${id}">${esc(message)}</p>` : "";
}

/**
 * The heading names Claude only when the creator returns to Claude's own host. It reads the
 * validated redirect host, never the self-asserted client name.
 */
function heading(redirectHost: string): string {
  const host = redirectHost.toLowerCase();
  const toClaude = /(^|\.)claude\.(ai|com)$/.test(host);
  return toClaude ? "Connect June to Claude" : "Connect June";
}

export function renderForm(v: FormView): string {
  const e = v.errors ?? {};
  const anyError = Object.values(e).some(Boolean);
  const summary = e.form
    ? e.form
    : anyError
      ? "Almost there. Check the highlighted fields below."
      : "";
  const keyHint =
    v.keyCleared && !e.key
      ? `<p class="hint">For your safety we never keep your key on this page. Paste it again.</p>`
      : "";
  const xInvalid = Boolean(e.x || e.handles);
  const igInvalid = Boolean(e.ig || e.handles);
  const describe = (id: string, on: boolean) => (on ? ` aria-describedby="${id}"` : "");
  // The field already shows an @, so drop a typed one when we re-show the value (display only).
  const shown = (raw?: string) => (raw ?? "").trim().replace(/^@/, "");

  const top = `<h1>${esc(heading(v.redirectHost))}</h1>
<p class="lede">Takes a minute. You only do this once.</p>`;

  const card = `<p class="via"><strong>${esc(v.clientName)}</strong> wants to use June. You'll go back to <strong>${esc(v.redirectHost)}</strong>.</p>
${v.loopbackOnly ? `<p class="warn"><span aria-hidden="true">⚠️</span>This app runs on your own computer (localhost). Only continue if you just started the connection yourself.</p>` : ""}
${summary ? `<p class="alert" role="alert"><span aria-hidden="true">😕</span>${esc(summary)}</p>` : ""}
<form method="post" action="/authorize" autocomplete="off">
<input type="hidden" name="tx" value="${esc(v.tx)}">
<div class="field key">
<label for="monid_key">Paste your Monid key</label>
<input id="monid_key" name="monid_key" type="password" required minlength="8" maxlength="512" placeholder="monid_live_…" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" data-1p-ignore data-lpignore="true"${e.key ? ` aria-invalid="true"` : ""}${describe("key_msg", Boolean(e.key))}>
${fieldError("key_msg", e.key)}${keyHint}
<details>
<summary>No key yet? Get one free <i aria-hidden="true">→</i></summary>
<ol class="steps">
<li><b aria-hidden="true">1</b><span>Sign up at <a href="${esc(MONID_SIGNUP_URL)}" target="_blank" rel="noopener noreferrer">monid.ai</a> <em>· new accounts get free credit</em></span></li>
<li><b aria-hidden="true">2</b><span>Create an API key</span></li>
<li><b aria-hidden="true">3</b><span>Paste it here</span></li>
</ol>
<a class="guide" href="${esc(MONID_KEY_GUIDE_URL)}" target="_blank" rel="noopener noreferrer">Show me how ↗</a>
</details>
</div>
<fieldset>
<legend>Your handles <span>· add at least one</span></legend>
<div class="handles">
<div class="field">
<label class="sr" for="x_handle">X handle</label>
<div class="at"><span aria-hidden="true">@</span><input id="x_handle" name="x_handle" type="text" maxlength="31" placeholder="your X handle" value="${esc(shown(v.values?.x))}" autocapitalize="none" autocorrect="off" spellcheck="false"${xInvalid ? ` aria-invalid="true"` : ""}${describe("x_msg", Boolean(e.x))}>${X_ICON}</div>
${fieldError("x_msg", e.x)}
</div>
<div class="field">
<label class="sr" for="ig_handle">Instagram handle</label>
<div class="at"><span aria-hidden="true">@</span><input id="ig_handle" name="ig_handle" type="text" maxlength="31" placeholder="your Instagram handle" value="${esc(shown(v.values?.ig))}" autocapitalize="none" autocorrect="off" spellcheck="false"${igInvalid ? ` aria-invalid="true"` : ""}${describe("ig_msg", Boolean(e.ig))}>${IG_ICON}</div>
${fieldError("ig_msg", e.ig)}
</div>
</div>
${fieldError("handles_msg", e.handles)}
</fieldset>
<button type="submit">Connect June</button>
<p class="fine">🔒 Your key is encrypted and used only for you. June never posts for you and never asks for passwords.</p>
</form>`;
  return shell("Connect June", top, card);
}

/** A dead-end page for problems we must not redirect (unknown client, bad redirect_uri, expired form). */
export function renderProblem(title: string, message: string, next: string): string {
  return shell(
    title,
    `<h1>${esc(title)}</h1>
<p class="lede">${esc(message)}</p>`,
    `<p class="next"><span aria-hidden="true">👉</span> ${esc(next)}</p>`,
  );
}
