# 06 · Monid (the creator's data, on the creator's credit)

All facts come from research/07, which fetched the official docs and the public endpoint cards on 2026-12-20.

## The API we use

- **Request:** `POST https://api.monid.ai/v1/run` with `Authorization: Bearer <creator key>` and body `{provider, endpoint, input:{queryParams|body|pathParams}, maxCost}`.
  - The OpenAPI schema nests the input. The quickstart shows it flat, which contradicts that.
  - Follow the schema and the cookbook's working `src/monid.ts`, which uses `input:{queryParams}` with `maxCost: 0.002`.
  - Verify each endpoint with a real key before wiring it.
- **Headers:** send `Idempotency-Key` (kept 7 days), so a retry never double-charges.
- **maxCost:**
  - If the estimate is above `maxCost`, the call returns 400 `MAX_COST_EXCEEDED` and nothing is charged.
  - Per-result endpoints can go over the cap, so we also cap `limit`.
- **Response:**
  - Sync answers return 200 with the run, and the HTTP status mirrors the provider's.
  - `COMPLETED` means the provider answered; check `providerResponse.httpStatus`.
  - Slow endpoints answer 202; poll `GET /v1/runs/{runId}`, with a total budget of ~60 s per tool call so we stay far below Claude's 240 s limit.
- **Errors → what we tell the creator** (all show up as `warnings[]`):
  - 401 → "Your Monid key stopped working; reconnect June".
  - 402 `WALLET_INSUFFICIENT_FUNDS` → "Your Monid credit ran out (top up at app.monid.ai)".
  - 429 → retry once after `Retry-After`, then a warning.
  - 410 `ENDPOINT_RETIRED` → switch to the fallback endpoint.
- **Free tier:**
  - `sft` endpoints are $0, shared at 50/hour and 200/day per workspace.
  - There is **no free X endpoint**.
  - New accounts get $1 free credit with no card.

## Endpoints (primary → fallback)

- **X, creator's posts:** `anyapi /twitter.user_posts` ($0.0003/call; likes, replies, retweets, quotes, views; by handle) → `crawl4ai /x/user-tweets` ($0.00013, no views).
- **X, niche trends:** `anyapi /twitter.search` ($0.0004/call; advanced syntax, e.g. `<keyword> min_faves:50 -filter:replies`, sorted by engagement) → `everyinfra /twitter/search` ($0.000792/result, cap the limit at 10).
- **Instagram, creator's posts:** `sft /free/instagram/posts` ($0; 12 posts by default; about 1 min, so run it async and cache it) → `everyinfra /instagram/user_posts` ($0.000556/result, cap 12).
- **Instagram, niche trends:** `everyinfra /instagram/hashtag` ($0.000556/result; `results_type=reels`; cap 8 per hashtag, at most 2 hashtags) → `anyapi /instagram.hashtag_top_posts` ($0.00188/call).

## Cost per "what should I post today?"

- **Cold (nothing cached):**
  - X posts: $0.0003
  - 2 X searches: $0.0008
  - IG posts: $0
  - 2 × 8 hashtag results: ≈ $0.0089
  - Total ≈ **$0.010**
- **Warm (within the hour):** $0.
- A creator's $1 signup credit therefore covers roughly 100+ cold sessions.
- `spentTodayUsd` is shown in the result, so June is honest about cost.

## Normalization

- Every adapter maps provider JSON to `Post` (`src/core/contracts.ts`): id, url, author, text, ISO `postedAt`, kind, and metrics `{likes, comments, shares, views|null}`.
- Unknown or missing numbers become 0, and views become null.
- Each adapter has a fixture-based unit test using a saved real response with personal data removed.

## Caching and ledger

- **Cache key:** sha256(provider + endpoint + canonical JSON input), stored in `monid_cache` with a 1-hour TTL.
- **Ledger:** each run is written to `monid_calls` (creator, endpoint, status, cost, run id, cached).
- **Sharing:** the cache is shared across creators for public data (hashtags, searches), which lowers everyone's cost. A creator's own posts are only cached under keys that include their handle.

## Later: "Sign in with Monid"

- Monid offers OAuth for third-party apps: auth code plus PKCE, `resource=https://api.monid.ai/v1`, and it bills the user's own wallet.
- Its discovery document even lists a DCR endpoint (`https://api.monid.ai/oauth/register`).
- That would remove the key box entirely. It isn't verified, so it's a post-hackathon item. The docs say client credentials are issued by emailing support@monid.ai.
