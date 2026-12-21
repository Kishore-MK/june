/**
 * Server-rendered HTML for /authorize, the page Claude opens to connect June. No client JavaScript;
 * plain form POSTs. Every dynamic value goes through esc(). Passwords are never echoed back, and no
 * screen asks for a Monid key (Claude uses the creator's own Monid connector). Style: monochrome tokens copied from app/globals.css (plans/12-monochrome-design.md),
 * because this page cannot load the site's CSS. System fonts, inline SVG, no colour.
 */
import { createHash } from "node:crypto";
import { PASSWORD_MIN } from "./password";

export function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const MONID_SIGNUP_URL = "https://app.monid.ai";
/** Monid's API-key quickstart, rendered page (source: plans/research/07-monid-names.md). */
export const MONID_KEY_GUIDE_URL = "https://monid.ai/docs/guide/quickstart-api";

const CSS = `
:root{color-scheme:light dark;--bg:#f2f2f2;--surface:#fff;--surface-2:#f7f7f7;--fill:#ebebeb;--line:#e3e3e3;
--ink:#0a0a0a;--ink-2:#3a3a3a;--muted:#6b6b6b;--faint:#a3a3a3;--invert:#0a0a0a;--invert-ink:#fff;
--ease:cubic-bezier(.2,.8,.2,1);
--font:"SF Pro Display","SF Pro Text",-apple-system,BlinkMacSystemFont,system-ui,"Segoe UI","Helvetica Neue",Helvetica,Arial,sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#0a0a0a;--surface:#151515;--surface-2:#1b1b1b;--fill:#232323;
--line:#2a2a2a;--ink:#f5f5f5;--ink-2:#d4d4d4;--muted:#9a9a9a;--faint:#5e5e5e;--invert:#f5f5f5;--invert-ink:#0a0a0a}
.card{border:1px solid var(--line)}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100dvh;background:var(--bg);color:var(--ink);
font:16px/1.5 var(--font);-webkit-font-smoothing:antialiased;display:flex;flex-direction:column}
main{width:100%;max-width:440px;margin:0 auto;padding:28px 16px 32px;flex:1}
.brand{display:flex;align-items:center;gap:8px;margin:0 4px 28px;font-size:17px;font-weight:600;letter-spacing:-.02em}
.brand i{display:block;width:22px;height:22px;border-radius:50%;background:var(--ink)}
.card{background:var(--surface);border-radius:28px;padding:28px 22px 24px}
h1{margin:0;font-size:32px;line-height:1.08;font-weight:600;letter-spacing:-.04em}
.lede{margin:10px 0 0;color:var(--muted);font-size:15px;line-height:1.45}
.via{display:flex;align-items:center;gap:12px;margin:22px 0 0;padding:12px 14px;border-radius:14px;background:var(--surface-2);font-size:14px;line-height:1.35;color:var(--ink-2)}
.via svg{flex:none;width:20px;height:20px;color:var(--ink)}
.via b{color:var(--ink);font-weight:600;word-break:break-word}
.warn{margin:12px 0 0;padding:12px 14px;border-radius:14px;border:1px solid var(--line);font-size:14px;line-height:1.4;color:var(--ink-2)}
.alert{margin:20px 0 0;padding:12px 16px;border-radius:14px;background:var(--fill);font-size:14.5px;font-weight:600;line-height:1.4}
form{margin:0}
.fields{display:grid;gap:16px;margin-top:24px}
label,legend{display:block;margin:0 0 7px;padding:0;font-size:13px;font-weight:500;color:var(--muted)}
legend span{color:var(--faint)}
input{display:block;width:100%;height:48px;padding:0 14px;border:1px solid transparent;border-radius:14px;background:var(--surface-2);
color:var(--ink);font:inherit;font-size:16px;outline:none;-webkit-appearance:none;appearance:none;transition:border-color .18s var(--ease),background-color .18s var(--ease)}
input::placeholder{color:var(--faint)}
input:hover{border-color:var(--line)}
input:focus-visible{border-color:var(--ink);background:var(--surface);outline:1px solid var(--ink)}
input[aria-invalid=true]{border-color:var(--ink)}
.msg,.hint{margin:7px 2px 0;font-size:13px;line-height:1.4}
.msg{color:var(--ink);font-weight:600}
.hint{color:var(--muted)}
.hint a,.switch a,.switch button,.help a{color:var(--ink);font-weight:600;text-underline-offset:3px}
fieldset{margin:0;padding:0;border:0;min-width:0}
.pair{display:grid;gap:10px}
.at{position:relative}
.at>span{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:var(--muted);pointer-events:none}
.at input{padding-left:32px;padding-right:44px}
.at svg{position:absolute;right:14px;top:50%;width:18px;height:18px;transform:translateY(-50%);color:var(--muted);pointer-events:none}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}
.primary{display:block;width:100%;height:48px;margin-top:24px;border:0;border-radius:999px;background:var(--invert);color:var(--invert-ink);
font:inherit;font-size:16px;font-weight:600;letter-spacing:-.01em;cursor:pointer;transition:opacity .18s var(--ease),transform .18s var(--ease)}
.primary:hover{opacity:.88}
.primary:active{transform:scale(.98)}
.primary:focus-visible,.linkbtn:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
.who{display:flex;align-items:center;gap:14px;margin:22px 0 0;padding:16px;border-radius:20px;border:1px solid var(--line)}
.avatar{flex:none;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:var(--fill);font-weight:600;font-size:17px}
.id{min-width:0}
.id b{display:block;font-weight:600;line-height:1.3;word-break:break-word}
.id small{display:block;color:var(--muted);font-size:14px;word-break:break-all}
.switch{margin:18px 0 0;text-align:center;font-size:14px;color:var(--muted)}
.linkbtn{display:inline;padding:0;margin:0;border:0;background:none;font:inherit;font-weight:600;color:var(--ink);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
details{margin:8px 2px 0}
summary{display:inline-block;font-size:13px;font-weight:600;cursor:pointer;list-style:none;text-decoration:underline;text-underline-offset:3px}
summary::-webkit-details-marker{display:none}
summary:focus-visible{outline:2px solid var(--ink);outline-offset:2px;border-radius:4px}
.help{margin:10px 0 0;padding:14px 16px;border-radius:14px;background:var(--surface-2);font-size:13.5px;line-height:1.5;color:var(--ink-2)}
.help ol{margin:0;padding-left:18px}
.help p{margin:8px 0 0}
.check{display:flex;align-items:center;gap:12px;margin:12px 0 0;padding:12px 14px;border-radius:14px;background:var(--surface-2);font-size:14.5px;font-weight:500;color:var(--ink);cursor:pointer}
.check input{flex:none;width:20px;height:20px;margin:0;padding:0;border:1.5px solid var(--muted);border-radius:6px;background:var(--surface);display:grid;place-items:center;cursor:pointer}
.check input:checked{background:var(--ink);border-color:var(--ink)}
.check input:checked::after{content:"";width:10px;height:6px;margin-top:-2px;border:2px solid var(--surface);border-top:0;border-right:0;transform:rotate(-45deg)}
.check input:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.check small{display:block;color:var(--muted);font-size:13px;font-weight:400}
.fine{margin:16px 0 0;font-size:12.5px;line-height:1.45;color:var(--muted);text-align:center}
.next{margin:20px 0 0;font-size:15px;font-weight:600}
footer{padding:0 16px 24px;font-size:12.5px;color:var(--muted);text-align:center}
@media (min-width:520px){main{padding-top:56px}.card{padding:36px 36px 30px}h1{font-size:36px}}
@media (prefers-reduced-motion:reduce){*{transition:none}}
`.trim();

const CSS_HASH = createHash("sha256").update(CSS, "utf8").digest("base64");

const LINK_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></g></svg>`;

const X_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z"/></svg>`;

const IG_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5.5"/><circle cx="12" cy="12" r="4.2"/></g><circle cx="17.4" cy="6.6" r="1.2" fill="currentColor"/></svg>`;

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

/** card: the card body, already escaped. */
function shell(title: string, card: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f2f2f2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<div class="brand"><i aria-hidden="true"></i>June</div>
<div class="card">
${card}
</div>
</main>
<footer>June never posts for you and never asks for your X or Instagram password.</footer>
</body>
</html>`;
}

/** What every /authorize screen knows about the app that sent the creator here. */
export interface AppView {
  /** Display name the client registered (self-asserted, so shown next to the redirect host). */
  clientName: string;
  /** Host the creator returns to after connecting, e.g. claude.ai. */
  redirectHost: string;
  /** True when every registered redirect is a localhost address (MCP: warn the person). */
  loopbackOnly: boolean;
  /** The signed form binding (hidden field on every form). */
  tx: string;
}

export interface FieldErrors {
  form?: string;
  name?: string;
  username?: string;
  password?: string;
  key?: string;
  handles?: string;
  x?: string;
  ig?: string;
}

/** The heading names Claude only for Claude's own host (validated redirect, not the client name). */
function isClaude(redirectHost: string): boolean {
  return /(^|\.)claude\.(ai|com)$/.test(redirectHost.toLowerCase());
}

function appName(v: AppView): string {
  return isClaude(v.redirectHost) ? "Claude" : v.clientName;
}

function via(v: AppView): string {
  return `<p class="via">${LINK_ICON}<span><b>${esc(v.clientName)}</b> wants to use your June account. You'll go back to <b>${esc(v.redirectHost)}</b>.</span></p>
${v.loopbackOnly ? `<p class="warn">This app runs on your own computer (localhost). Only continue if you just started the connection yourself.</p>` : ""}`;
}

function alert(errors: FieldErrors): string {
  const any = Object.values(errors).some(Boolean);
  const text = errors.form ?? (any ? "Check the fields marked below." : "");
  return text ? `<p class="alert" role="alert">${esc(text)}</p>` : "";
}

function msg(id: string, message?: string): string {
  return message ? `<p class="msg" id="${id}">${esc(message)}</p>` : "";
}

function invalid(id: string, message?: string): string {
  return message ? ` aria-invalid="true" aria-describedby="${id}"` : "";
}

function hidden(v: AppView, step: string): string {
  return `<input type="hidden" name="tx" value="${esc(v.tx)}"><input type="hidden" name="step" value="${esc(step)}">`;
}

/** A link-looking button that posts a step (no JavaScript, keeps the tx). */
function stepLink(v: AppView, step: string, lead: string, label: string): string {
  return `<form class="switch" method="post" action="/authorize"><input type="hidden" name="tx" value="${esc(v.tx)}">${esc(lead)} <button class="linkbtn" type="submit" name="step" value="${esc(step)}">${esc(label)}</button></form>`;
}

const TEXT = `autocapitalize="none" autocorrect="off" spellcheck="false"`;

export function renderSignIn(
  v: AppView,
  values: { username?: string } = {},
  errors: FieldErrors = {},
): string {
  const card = `<h1>Sign in to June</h1>
<p class="lede">Sign in to connect June to ${esc(appName(v))}.</p>
${via(v)}
${alert(errors)}
<form method="post" action="/authorize">
${hidden(v, "signin")}
<div class="fields">
<div><label for="username">Username</label>
<input id="username" name="username" type="text" required maxlength="24" autocomplete="username" ${TEXT} value="${esc(values.username ?? "")}"${invalid("username_msg", errors.username)}>
${msg("username_msg", errors.username)}</div>
<div><label for="password">Password</label>
<input id="password" name="password" type="password" required maxlength="128" autocomplete="current-password"${invalid("password_msg", errors.password)}>
${msg("password_msg", errors.password)}</div>
</div>
<button class="primary" type="submit">Sign in</button>
</form>
${stepLink(v, "view_signup", "New here?", "Create an account")}`;
  return shell("Sign in to June", card);
}

export function renderSignUp(
  v: AppView,
  values: { name?: string; username?: string } = {},
  errors: FieldErrors = {},
): string {
  const card = `<h1>Create your June account</h1>
<p class="lede">One account for June in ${esc(appName(v))} and on the web.</p>
${via(v)}
${alert(errors)}
<form method="post" action="/authorize">
${hidden(v, "signup")}
<div class="fields">
<div><label for="name">Name</label>
<input id="name" name="name" type="text" required maxlength="60" autocomplete="name" value="${esc(values.name ?? "")}"${invalid("name_msg", errors.name)}>
${msg("name_msg", errors.name)}</div>
<div><label for="username">Username</label>
<input id="username" name="username" type="text" required minlength="3" maxlength="24" autocomplete="username" ${TEXT} value="${esc(values.username ?? "")}"${invalid("username_msg", errors.username)}>
${errors.username ? msg("username_msg", errors.username) : `<p class="hint">Letters, numbers, dots and underscores.</p>`}</div>
<div><label for="password">Password</label>
<input id="password" name="password" type="password" required minlength="${PASSWORD_MIN}" maxlength="128" autocomplete="new-password"${invalid("password_msg", errors.password)}>
${errors.password ? msg("password_msg", errors.password) : `<p class="hint">At least ${PASSWORD_MIN} characters. A short phrase is easiest to remember.</p>`}</div>
</div>
<button class="primary" type="submit">Create account</button>
</form>
${stepLink(v, "view_signin", "Have an account?", "Sign in")}`;
  return shell("Create your June account", card);
}

export function renderSetup(
  v: AppView,
  account: { name: string },
  values: { x?: string; ig?: string; fresh?: boolean } = {},
  errors: FieldErrors = {},
): string {
  // The field already shows an @, so drop a typed one when we re-show the value (display only).
  const shown = (raw?: string) => (raw ?? "").trim().replace(/^@/, "");
  const handleErr = Boolean(errors.handles);
  const card = `<h1>One last step</h1>
<p class="lede">Hi ${esc(account.name)}. Which accounts should June learn from? No passwords, no keys.</p>
${via(v)}
${alert(errors)}
<form method="post" action="/authorize" autocomplete="off">
${hidden(v, "setup")}
<div class="fields">
<fieldset><legend>Your handles <span>· X, Instagram or both</span></legend>
<div class="pair">
<div><label class="sr" for="x_handle">X handle</label>
<div class="at"><span aria-hidden="true">@</span><input id="x_handle" name="x_handle" type="text" maxlength="31" placeholder="X handle" value="${esc(shown(values.x))}" ${TEXT}${errors.x ? invalid("x_msg", errors.x) : handleErr ? invalid("handles_msg", errors.handles) : ""}>${X_ICON}</div>
${msg("x_msg", errors.x)}</div>
<div><label class="sr" for="ig_handle">Instagram handle</label>
<div class="at"><span aria-hidden="true">@</span><input id="ig_handle" name="ig_handle" type="text" maxlength="31" placeholder="Instagram handle" value="${esc(shown(values.ig))}" ${TEXT}${errors.ig ? invalid("ig_msg", errors.ig) : handleErr ? invalid("handles_msg", errors.handles) : ""}>${IG_ICON}</div>
${msg("ig_msg", errors.ig)}</div>
</div>
<label class="check" for="starting_fresh"><input id="starting_fresh" name="starting_fresh" type="checkbox"${values.fresh ? " checked" : ""}><span>I’m just starting<small>No posts yet. June will ask a few questions instead.</small></span></label>
${msg("handles_msg", errors.handles)}</fieldset>
</div>
<button class="primary" type="submit">Connect June</button>
<p class="fine">Claude reads your public posts through your own Monid connector. June never posts for you.</p>
</form>`;
  return shell("Connect June", card);
}

export function renderContinue(v: AppView, account: { name: string; username: string }): string {
  const initial = [...account.name.trim()][0]?.toUpperCase() ?? "J";
  const card = `<h1>Connect June to ${esc(appName(v))}</h1>
<p class="lede">${esc(appName(v))} will see your June ideas and history. It can't post for you.</p>
${via(v)}
<div class="who"><span class="avatar" aria-hidden="true">${esc(initial)}</span><span class="id"><b>${esc(account.name)}</b><small>@${esc(account.username)}</small></span></div>
<form method="post" action="/authorize">
${hidden(v, "allow")}
<button class="primary" type="submit">Continue as ${esc(account.name)}</button>
</form>
${stepLink(v, "switch", "Not you?", "Sign in as someone else")}`;
  return shell("Connect June", card);
}

/** A dead-end page for problems we must not redirect (unknown client, bad redirect_uri, expired form). */
export function renderProblem(title: string, message: string, next: string): string {
  return shell(
    title,
    `<h1>${esc(title)}</h1>
<p class="lede">${esc(message)}</p>
<p class="next">${esc(next)}</p>`,
  );
}
