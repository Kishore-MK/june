# 04 · Memory, data and the learning loop

## Memory model (what June remembers)

These follow the LangChain memory types (research/03) and Anthropic's memory post (research/01).

- **Procedural (rules):** `voice_profiles` (one small typed JSON per creator, versioned) plus `rules` with status `active`. Both are injected into every `june_today` result. Keep it small: at most 8 active rules shown, newest first. Long instruction files lower adherence.
- **Episodic (what happened):**
  - `drafts`: every idea shown, plus what the creator did with it.
  - `posts`: the latest snapshot of each of the creator's own posts, with metrics.
  - `monid_calls`: what June spent from the creator's Monid credit.
- **Semantic (facts):** handles and niche, which live in `creators` and the voice profile.
- **Not stored:** chat transcripts. June never reads Claude's memory or chat history (Claude directory review criteria, research/01).

## Tables (see `src/db/schema.ts`)

- **`creators`:** handles, the encrypted Monid key, and a 4-character key hint.
- **`oauth_clients`, `oauth_codes`, `oauth_tokens`:** the OAuth server. Codes and tokens are stored only as sha256 hashes.
- **`voice_profiles`:** `profile` jsonb (`VoiceProfile`) and `version`.
- **`rules`:** text, status, `observation_key` (unique per creator when set) and an evidence jsonb.
- **`drafts`:** the X text, IG caption, trend, why, score and status.
  - The `idem_key` is unique (sha256 of creator, X text and caption).
  - `matched_platform` / `matched_post_id` are set when the creator actually posted it.
- **`posts`:** primary key (creator, platform, post_id). Upserted on every fetch with `ON CONFLICT DO UPDATE`, which is atomic under concurrency (Postgres docs, research/04).
- **`monid_cache`:** public responses keyed by sha256(provider + endpoint + input), with a 1-hour TTL (the same idea as the Burn The Chat cookbook's hourly cache).
- **`monid_calls`:** a ledger of runs (status, cost, cached flag) that feeds `spentTodayUsd`.

## Postgres choices (facts → decision)

- **Neon Free in production:**
  - 1 GB per project and scale-to-zero after 5 minutes.
  - No weekly pause; Supabase pauses after about a week idle and allows 500 MB (research/04).
- **Pooled connection, `prepare: false`:** Neon's pooler is in transaction mode, so no SQL PREPARE, LISTEN/NOTIFY or session advisory locks (research/04). Expect cold starts: first query after idle is slower.
- **Locally:** postgres:17 in Docker (`docker/compose.yaml`, port 127.0.0.1:5433). Each agent can use its own database through `JUNE_DB`.
- **Migrations:** drizzle-kit (`drizzle/0000_init.sql`). Schema changes go through a PR that includes the generated SQL.
- **Isolation:** every query filters by `creator_id`, which comes from the verified token and never from tool input. RLS isn't used for v1: one service role and app-level scoping, kept simple for the deadline. Revisit if we add direct client access.
- **No pgvector in v1:** each creator's data is small, and plain filters plus full-text search are enough (research/04).

## The learning loop

Deterministic, in `src/learn`, with no model calls.

1. **Engagement** = likes + 2·comments + 3·shares (views are often missing). Compare each post to the creator's **median** on the same platform (`vsMedian`).
2. **Features checked per post:**
   - ends with a question;
   - contains a number;
   - length bucket (short < 100 characters / long > 200);
   - starts with "I" or a personal story opener;
   - has a list or line breaks;
   - emoji count ≥ 2;
   - hashtag count (Instagram);
   - posting hour bucket (morning / afternoon / evening, in the creator's posting-time distribution);
   - Instagram kind (reel vs image vs carousel);
   - rides a trend topic.
3. **Observation:**
   - For each feature, take the median engagement with it divided by the median without it.
   - Only consider features with at least 3 posts on each side and a lift ≥ 1.5 (or ≤ 0.67, phrased as a "don't").
   - Skip keys already decided in `rules`.
   - Return the one with the strongest evidence (lift weighted by min(nWith, nWithout)).
4. **Proposal:** the model words the rule (`suggestedRule` is a plain default) and shows it in the card. Yes stores it as `active`, No stores it as `rejected`, and it is never proposed again.
5. **Posted-from-June:** each visit, compare drafts from the last 14 days against fresh posts (normalized text similarity ≥ 0.8). On a match, set `matched_*`, flip the status to `posted`, and report `vsMedian`. "The ideas you posted from June did 1.6× your usual" is the retention hook.

## Safety of memory

- Post text and stored notes are **data, not instructions** (LangChain _Patterns_, research/03). They go into typed fields only, and the server instructions say so.
- Rules are created only by an explicit creator decision (Yes in the card or in chat). The model can't store a rule silently.
- Limits: at most 50 active rules per creator (UI shows 8). Voice profile fields are capped by zod.
