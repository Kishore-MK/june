# Research: memory + Postgres (fetched 2026-12-20 by research agent)

## mem0
- Apache 2.0; library, self-hosted Docker server, or managed platform. https://github.com/mem0ai/mem0
- Needs its own LLM + embedder (OSS: you provision and pay; default needs OPENAI_API_KEY; README and docs disagree on default model). https://docs.mem0.ai/open-source/overview , https://docs.mem0.ai/platform/platform-vs-oss
- Current algorithm: single-pass ADD-only (one LLM call, no UPDATE/DELETE); extraction is additive; contradictions not auto-resolved; corrections need explicit update/delete. https://docs.mem0.ai/migration/oss-v2-to-v3 , https://docs.mem0.ai/core-concepts/how-it-works
- infer=False stores payload verbatim (no LLM). https://docs.mem0.ai/core-concepts/memory-operations/add
- Scopes user_id/agent_id/app_id/run_id; SQL source of truth + vector DB + entity store. https://docs.mem0.ai/core-concepts/memory-types
- pgvector supported (HNSW / DiskANN). https://docs.mem0.ai/components/vectordbs/dbs/pgvector
- Graph memory, decay, temporal, Dream = platform only.
- Hosted MCP https://mcp.mem0.ai/mcp (11 tools). https://docs.mem0.ai/platform/mem0-mcp
- Free plan: 10K adds/1K retrievals per month first 30 days (model calls included); 50K/10K with own LLM key. https://mem0.ai/pricing
- Latency: paper search p50 0.148 s / p95 0.200 s (https://arxiv.org/html/2504.19413); managed p50 ~0.88-1.09 s (README).

## Anthropic memory tool
- Client-side tool on /v1/messages; applies only when our code runs the loop -> not usable inside Claude.ai. https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
- Claude.ai built-in memory: no documented connector access. https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context

## PostgreSQL (docs v19)
- INSERT ... ON CONFLICT DO UPDATE: atomic insert-or-update under concurrency; arbiter = unique index / non-deferrable constraint. https://www.postgresql.org/docs/current/sql-insert.html
- SELECT ... FOR UPDATE SKIP LOCKED for queue tables (inconsistent view; not for general reads). https://www.postgresql.org/docs/current/sql-select.html
- RLS default-deny; owners/superusers/BYPASSRLS bypass unless FORCE ROW LEVEL SECURITY. https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- JSONB + GIN (jsonb_path_ops supports @>, @?, @@); any update locks whole row -> keep docs small. https://www.postgresql.org/docs/current/datatype-json.html
- Full-text search tsvector/tsquery/@@, indexable. https://www.postgresql.org/docs/current/textsearch-intro.html
- Transactions atomic + durable. https://www.postgresql.org/docs/current/tutorial-transactions.html

## pgvector
- v1.0.0, PG15+; exact search by default; HNSW (better recall, slower build) / IVFFlat (needs data first); 2,000-dim index limit. https://github.com/pgvector/pgvector

## Free hosted Postgres
- Neon Free: 100 projects, 1 GB/project, 100 CU-h/project/month, autoscale to 2 CU, scale-to-zero after 5 min (always on), 5 GB egress. https://neon.com/pricing
- Neon pooler (transaction mode): no SET, LISTEN/NOTIFY, SQL PREPARE, session advisory locks; 10,000 pooled clients. https://neon.com/docs/connect/connection-pooling
- Supabase Free: 2 projects, 500 MB DB, pauses after ~1 week low activity, no backups. https://supabase.com/pricing , https://supabase.com/docs/guides/platform/free-project-pausing

## Inference (agent)
- mem0 needs an LLM per inferred add -> conflicts with "host model thinks, owner pays nothing"; host model can write structured records via our tools (= infer=False idea).
- Plain Postgres tables + JSONB fit (profile, versioned rules, snapshots, receipts); mem0's additive store doesn't resolve contradictions (bad for versioned rules).
- Receipts: unique idempotency_key + INSERT ... ON CONFLICT DO NOTHING RETURNING. Queues: FOR UPDATE SKIP LOCKED in a transaction (works with Neon transaction pooler).
- Skip pgvector in v1; Neon over Supabase (no weekly pause; 1 GB).

## Not verified
- Neon cold-start latency; pgvector on free tiers; OpenMemory status; mem0 default LLM.
