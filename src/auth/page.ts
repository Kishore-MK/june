/**
 * Server-rendered HTML for /authorize: the only screen a creator sees. No client JavaScript;
 * a plain form POST. Every dynamic value goes through esc(). The Monid key is never echoed back.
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

const CSS = `
:root{--bg:#f7f3ec;--card:#fffdf9;--field:#fff;--ink:#1c1a17;--muted:#6b645a;--line:#e5dccd;
--accent:#e0673a;--ring:rgba(224,103,58,.22);--btn:#1c1a17;--btn-ink:#fffdf9;--err:#b3261e;
--err-bg:#fdecea;--warn-bg:#fff4d6;--warn:#7a5300;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#141311;--card:#1d1b18;--field:#171513;--ink:#f3eee6;
--muted:#a8a092;--line:#35312b;--ring:rgba(224,103,58,.35);--btn:#f3eee6;--btn-ink:#141311;
--err:#ffb4ab;--err-bg:#3a1c19;--warn-bg:#33290f;--warn:#f5d58a}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;align-items:center;
padding:20px 16px 32px;background:radial-gradient(900px 520px at 50% -180px,rgba(224,103,58,.20),transparent 65%),var(--bg);
color:var(--ink);font:16px/1.5 ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",sans-serif}
main{width:100%;max-width:440px;margin-top:4vh}
.card{background:var(--card);border:1px solid var(--line);border-radius:24px;padding:28px 22px 24px;
box-shadow:0 1px 2px rgba(28,26,23,.04),0 12px 40px -12px rgba(28,26,23,.12)}
.sun{display:block;width:44px;height:44px;margin-bottom:14px}
h1{margin:0 0 6px;font-size:28px;line-height:1.15;font-weight:700;letter-spacing:-.02em}
.lede{margin:0 0 14px;color:var(--muted)}
.via{margin:0 0 22px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;font-size:14px;color:var(--muted)}
.via strong{color:var(--ink);font-weight:600;word-break:break-word}
.alert{margin:0 0 18px;padding:12px 14px;border-radius:12px;background:var(--err-bg);color:var(--err);font-size:15px}
.warn{margin:0 0 18px;padding:12px 14px;border-radius:12px;background:var(--warn-bg);color:var(--warn);font-size:14px}
form{margin:0}
.field{margin:0 0 18px}
label,legend{display:block;margin:0 0 8px;padding:0;font-size:15px;font-weight:600}
legend span{font-weight:400;color:var(--muted)}
input{width:100%;height:52px;padding:0 14px;border:1.5px solid var(--line);border-radius:14px;background:var(--field);
color:var(--ink);font:inherit;font-size:16px;outline:none;transition:border-color .15s,box-shadow .15s;-webkit-appearance:none;appearance:none}
input:focus{border-color:var(--accent);box-shadow:0 0 0 4px var(--ring)}
input[aria-invalid=true]{border-color:var(--err)}
.key input{height:62px;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;font-size:16px;letter-spacing:.01em}
.get{display:inline-block;margin-top:10px;color:var(--accent);font-size:15px;font-weight:600;text-decoration:none}
.get:hover,.get:focus-visible{text-decoration:underline}
fieldset{margin:0 0 6px;padding:0;border:0;min-width:0}
.row{display:grid;grid-template-columns:1fr;gap:12px}
@media (min-width:420px){.row{grid-template-columns:1fr 1fr}}
.row .field{margin:0}
.row label{font-size:14px;font-weight:500;color:var(--muted)}
.at{position:relative}
.at span{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:var(--muted);pointer-events:none}
.at input{padding-left:31px}
.msg{margin:7px 0 0;font-size:14px;color:var(--err)}
.hint{margin:7px 0 0;font-size:14px;color:var(--muted)}
button{display:block;width:100%;height:56px;margin-top:22px;border:0;border-radius:14px;background:var(--btn);
color:var(--btn-ink);font:inherit;font-size:17px;font-weight:700;letter-spacing:-.01em;cursor:pointer;transition:transform .1s,opacity .15s}
button:hover{opacity:.92}
button:active{transform:scale(.99)}
button:focus-visible{outline:none;box-shadow:0 0 0 4px var(--ring)}
.fine{margin:16px 0 0;text-align:center;font-size:13.5px;color:var(--muted)}
footer{margin-top:18px;font-size:13px;color:var(--muted);text-align:center}
@media (min-width:480px){body{padding-top:40px}.card{padding:36px 32px 28px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`.trim();

const CSS_HASH = createHash("sha256").update(CSS, "utf8").digest("base64");

const SUN = `<svg class="sun" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle cx="24" cy="24" r="9" fill="#e0673a"/><g stroke="#e0673a" stroke-width="3" stroke-linecap="round"><path d="M24 4v6M24 38v6M4 24h6M38 24h6M9.9 9.9l4.2 4.2M33.9 33.9l4.2 4.2M9.9 38.1l4.2-4.2M33.9 14.1l4.2-4.2"/></g></svg>`;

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

function shell(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f7f3ec" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141311" media="(prefers-color-scheme: dark)">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<div class="card">
${SUN}
${body}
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

  const body = `
<h1>Connect June</h1>
<p class="lede">Paste your Monid key once. June uses it to read your public posts and what's trending, then helps you pick what to post today.</p>
<p class="via"><strong>${esc(v.clientName)}</strong> wants to use June. When you're done you'll go back to <strong>${esc(v.redirectHost)}</strong>.</p>
${v.loopbackOnly ? `<p class="warn">This app runs on your own computer (localhost). Only continue if you just started the connection yourself.</p>` : ""}
${summary ? `<p class="alert" role="alert">${esc(summary)}</p>` : ""}
<form method="post" action="/authorize" autocomplete="off">
<input type="hidden" name="tx" value="${esc(v.tx)}">
<div class="field key">
<label for="monid_key">Paste your Monid key</label>
<input id="monid_key" name="monid_key" type="text" required minlength="8" maxlength="512" placeholder="Your key from app.monid.ai" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"${e.key ? ` aria-invalid="true"` : ""}${describe("key_msg", Boolean(e.key))}>
${fieldError("key_msg", e.key)}${keyHint}
<a class="get" href="${MONID_SIGNUP_URL}" target="_blank" rel="noopener noreferrer">Get a free key ($1 credit, no card) →</a>
</div>
<fieldset>
<legend>Your handles <span>· add at least one</span></legend>
<div class="row">
<div class="field">
<label for="x_handle">X handle</label>
<div class="at"><span>@</span><input id="x_handle" name="x_handle" type="text" maxlength="31" placeholder="yourname" value="${esc(v.values?.x ?? "")}" autocapitalize="none" autocorrect="off" spellcheck="false"${xInvalid ? ` aria-invalid="true"` : ""}${describe("x_msg", Boolean(e.x))}></div>
${fieldError("x_msg", e.x)}
</div>
<div class="field">
<label for="ig_handle">Instagram handle</label>
<div class="at"><span>@</span><input id="ig_handle" name="ig_handle" type="text" maxlength="31" placeholder="yourname" value="${esc(v.values?.ig ?? "")}" autocapitalize="none" autocorrect="off" spellcheck="false"${igInvalid ? ` aria-invalid="true"` : ""}${describe("ig_msg", Boolean(e.ig))}></div>
${fieldError("ig_msg", e.ig)}
</div>
</div>
${fieldError("handles_msg", e.handles)}
</fieldset>
<button type="submit">Connect June</button>
<p class="fine">Your key is encrypted and used only for you. June never posts for you and never asks for passwords.</p>
</form>`;
  return shell("Connect June", body);
}

/** A dead-end page for problems we must not redirect (unknown client, bad redirect_uri, expired form). */
export function renderProblem(title: string, message: string, next: string): string {
  return shell(
    title,
    `<h1>${esc(title)}</h1>
<p class="lede">${esc(message)}</p>
<p class="via">${esc(next)}</p>`,
  );
}
