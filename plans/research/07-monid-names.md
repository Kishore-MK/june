# Research: Monid API + names (fetched 2026-12-20 by research agent; raw files in scratchpad/dl/monid2/)

## POST /v1/run (https://monid.ai/openapi.json , https://monid.ai/docs/api-reference/runs/start-an-endpoint-run.md)
- Body {provider, endpoint, input:{body, queryParams, pathParams}, maxCost?, tag?}; input has no extra fields. Quickstart/CLI show flat input (contradiction). Cookbook src/monid.ts (working code) uses input:{queryParams} with maxCost 0.002.
- maxCost: estimate above cap -> 400 MAX_COST_EXCEEDED, no charge; 0 = free only; per-result/metered can exceed.
- Idempotency-Key header (7 days); ?output=inline|omit|slice|link.
- Sync 200 (HTTP mirrors provider status) / async 202 + GET /v1/runs/{runId}; webhooks run.completed, run.failed.
- Statuses READY, RUNNING, STOPPING, COMPLETED (read providerResponse.httpStatus), FAILED, BLOCKED, STOPPED, TIMED_OUT.
- Billing: estimate held then settled; per-call charged regardless of result count (https://monid.ai/docs/guide/pricing.md); not charged: 408, provider 402 (as 502), most stopped runs; dispute via monid dispute.
- Errors {code, message, errorCode, hints}: 400, 401, 402 WALLET_INSUFFICIENT_FUNDS, 403 INSUFFICIENT_SCOPE, 404, 408, 409/422 idempotency, 410 ENDPOINT_RETIRED, 429 RATE_LIMITED (Retry-After), 502; FREE_LOOKUPS_USED.

## Auth
- API keys monid_live_..., shown once, workspace-bound, scopes {resource}:{action} (runs:create/get/list/update, wallet:read, usage:read, *), optional expiresAt. https://monid.ai/docs/guide/quickstart-api.md
- OAuth for third-party apps: client id/secret via support@monid.ai; auth code + PKCE; resource=https://api.monid.ai/v1; scopes openid profile email offline_access user:org:read; x-workspace-id header if no org claim; bills user's wallet. https://monid.ai/docs/integrations/oauth.md
- OIDC discovery https://api.monid.ai/.well-known/openid-configuration lists registration_endpoint https://api.monid.ai/oauth/register (DCR), device_code, S256; issuer https://clerk.app.monid.ai. (DCR usability unverified.)
- Hosted MCP https://mcp.monid.ai/v1 (Streamable HTTP, OAuth). https://monid.ai/docs/guide/quickstart-mcp.md

## Free tier
- free tag = $0 permanent, tighter per-workspace limits. 56 free endpoints; 25 sft: 50/hour + 200/day shared across Instagram/YouTube/TikTok/X/Reddit/LinkedIn, 300/day all sft. NO free X endpoint.
- New accounts: $1 free credit, no card (https://monid.ai/tools/instagram.md); MONID-SIGNUP = signup_credit (inferred to be the $1).

## Endpoints (cards: https://api.monid.ai/public/v1/providers/{p}/endpoints/{e})
- X user posts: anyapi /twitter.user_posts $0.0003/call (likes, replies, retweets, quotes, views, createdUtc; by handle); crawl4ai /x/user-tweets $0.00013 (no views); everyinfra /twitter/user_posts $0.000556/result; anyapi /twitter.user_tweets $0.0003 (incl replies).
- X search/trends: anyapi /twitter.search $0.0004/call (advanced syntax, full engagement); everyinfra /twitter/search $0.000792/result; anyapi /twitter.trends $0.00012 (topics only); everyinfra /twitter/trending $0.000556.
- IG user posts: sft /free/instagram/posts $0 (12 default, max 36; ~1 min/call); sft /free/instagram/reels $0 (12, cursor); everyinfra /instagram/user_posts $0.000556/result (username); anyapi /instagram.user_posts from $0.00045; scrapecreators /instagram/user-posts $0.00188.
- IG hashtag/trending: everyinfra /instagram/hashtag $0.000556/result (hashtag, results_type=reels); anyapi /instagram.hashtag_top_posts $0.00188; anyapi /instagram.reels_search $0.00188; scrapecreators /instagram/trending-reels $0.00188 (7 days).
- Param names NOT verified (inspect needs API key): sft handle+limit/cursor; everyinfra username/hashtag/keyword.

## Names
- June: only "June Creators" influencer-marketing app (not AI agent) https://apps.apple.com/us/app/-/id6474982935 ; no AI social agent named June found.
- Owl taken (camel-ai/owl 20.2k, GitOwl); Nox taken (wntrblm/nox, Nox sandbox); Mop risky (slop-mop same category); Lux taken. Tuck: clear (nearest Tuckr dotfiles). Dew: clear. Rejected: Hob, Wick, Lull, Moth, Kip. No trademark DB checks.
