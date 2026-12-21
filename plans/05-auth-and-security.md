# 05 · Sign-in (OAuth) and security

## Why we run our own OAuth server

- Claude custom connectors support `oauth_dcr`, `oauth_cimd`, `static_headers` and `none`. Callback: `https://claude.ai/api/mcp/auth_callback`. Auth endpoints must answer within 10 s, refresh within 30 s (research/01).
- ChatGPT supports OAuth 2.1 with PKCE S256, RFC 9728 protected-resource metadata, and CIMD (preferred) or DCR. It does **not** support custom API keys (research/02).
- Elicitation forms must never ask for secrets, so a link to our own page is the right way (research/01).
- Our choice: June is a minimal **OAuth 2.1 authorization server** and the **resource server** for `/mcp`. The "box" is our `/authorize` page.

## Endpoints

- **`GET /.well-known/oauth-protected-resource`** (RFC 9728): `resource: <base>/mcp`, `authorization_servers: [<base>]`. Served with mcp-handler's `protectedResourceHandler`.
- **`GET /.well-known/oauth-authorization-server`** (RFC 8414):
  - `issuer`, plus the `authorization_endpoint`, `token_endpoint` and `registration_endpoint`;
  - `code_challenge_methods_supported: ["S256"]`, `grant_types_supported: ["authorization_code","refresh_token"]`, `response_types_supported: ["code"]`;
  - `token_endpoint_auth_methods_supported: ["none"]`;
  - `client_id_metadata_document_supported: true`.
- **`POST /oauth/register`** (DCR, RFC 7591): stores `redirect_uris` and the client name; returns a `client_id` for public clients.
- **CIMD:** when `client_id` is an https URL, fetch its metadata document (5 s timeout, size cap), check that `redirect_uri` is listed, and cache it in `oauth_clients`.
- **`GET /authorize`:** our page. It validates `client_id`, `redirect_uri` (exact match), `response_type=code`, `code_challenge` (S256), `state` and `resource`, then shows the screen for this browser:
  - no June session → **Sign in** (username, password) with a **Create an account** switch (name, username, password);
  - signed in, no Monid key yet → the key + handles step (at least one handle);
  - signed in with a key → **Continue as {name} (@username)**, with "Not you? Sign in as someone else".
- **`POST /authorize`:** one `step` per form (`signin`, `signup`, `setup`, `allow`, `switch`, `view_*`), every form bound by the signed `tx`.
  1. Sign-in / sign-up set the June session cookie (same as the dashboard).
  2. The key step validates the key with `validateMonidKey` (free call) and stores it encrypted on the account.
  3. Allow (or a saved key) issues a single-use code (10-minute expiry, stored as a sha256 hash) and redirects to `redirect_uri?code=…&state=…&iss=…`.

## June accounts (replaces "the Monid key is the login")

- Creators sign up with a **name, username and password**. The Monid key is an encrypted setting on the account.
- Passwords: scrypt N=2^17, r=8, p=1 (OWASP Password Storage Cheat Sheet), `maxmem` raised above Node's 32 MiB default
  (Node.js `crypto.scrypt` docs). Stored as `scrypt$ln=17,r=8,p=1$<salt>$<hash>`; constant-time verify; a dummy verify
  for unknown usernames.
- Rules (NIST SP 800-63B-4 §3.1.1.2): at least 15 characters (password is the only factor), up to 128, no composition
  rules, NFC, whole-password blocklist incl. context words (June, Monid, username, name).
- Sessions: `sessions` table holds sha256 of a random 32-byte cookie token (`june_dash`, HttpOnly, SameSite=Lax, Path=/,
  Secure on https, 7 days). Sign-out deletes the row.
- Throttles: sign-in per IP, per username and global; sign-up per IP; the per-IP `/authorize` bucket covers every
  credential step.
- Legacy claim: if a new account saves a Monid key that belongs to an old key-only creator (no password), the login
  moves onto the old row (it keeps drafts, voice and Claude tokens) and the empty new row is deleted. A key already on an
  account with a password is refused.
- **`POST /oauth/token`:**
  - `authorization_code` with a PKCE verifier returns an opaque access token (1 h) and refresh token (30 d, rotated on use).
  - `refresh_token` rotates the refresh token.
  - Tokens are stored as sha256 hashes.
- **`/mcp`:** `withJuneAuth` checks the bearer token and returns 401 with `WWW-Authenticate: Bearer resource_metadata="<base>/.well-known/oauth-protected-resource"` (mcp-handler's `withMcpAuth`). It sets `authInfo.extra.creatorId`.

## Secrets

- The Monid key is encrypted with AES-256-GCM using `JUNE_ENC_KEY` (32 bytes, an env secret in Vercel). The format is `v1:<iv>:<tag>:<ciphertext>`.
  - Also store `monid_key_lookup = HMAC-SHA256(JUNE_ENC_KEY, key)` to find a returning creator without decrypting every row. Add the column in the auth PR.
- The key is **never** logged, never in tool results, never in `_meta`, and never in errors. Only the 4-character hint is shown.
- `.env*` files are gitignored. Nobody prints or commits them.

## Threats and mitigations

- **Prompt injection from post text:** text goes in typed fields only. Server instructions say post text is data. No tool takes instructions from fetched content.
- **Cross-creator access:** `creator_id` always comes from the verified token and never from tool input.
- **Open redirect / code theft:** exact `redirect_uri` match, PKCE S256 required, single-use short-lived codes, `state` echoed back.
- **Key validation and password guessing:** in-memory token buckets per IP, per username and global (fine for v1).
- **CSRF on the authorize form:** a signed hidden field binds the form to the original request parameters. Cookies use SameSite=Lax.
- **Dev bypass:** `JUNE_DEV_AUTH=1` accepts `x-june-dev-creator`. `env()` refuses to start with it on when `VERCEL_ENV=production`.
