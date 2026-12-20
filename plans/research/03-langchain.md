# Research: LangChain / LangGraph / Deep Agents (fetched 2026-12-20 by research agent)

## Deep Agents harness
- 8 parts: write_todos planning (opt-in since v0.7), virtual filesystem (pluggable backends), subagents via task tool, middleware, summarization/offloading, HITL (interrupt_on), AGENTS.md memory, SKILL.md skills. https://docs.langchain.com/oss/python/deepagents/overview , https://docs.langchain.com/oss/python/deepagents/harness
- Reasons: planning for long tasks; subagents quarantine heavy subtasks; skills = progressive disclosure; memory files always loaded; HITL for destructive ops / expensive API calls. Prompt caching auto on static sections.
- Large tool results (>~20k tokens) offloaded to /large_tool_results/{id} with preview + path; summarize at 85% of window (Oct 2026 blog). https://langchain.com/blog/context-engineering-deep-agents-remember
- "Enforce boundaries at the tool/sandbox level, not by expecting the model to self-police." https://github.com/langchain-ai/deepagents

## LangGraph persistence + HITL
- Checkpoint (StateSnapshot) per super-step: values, next, config(thread_id, checkpoint_ns, checkpoint_id), metadata, created_at, parent_config, tasks. https://docs.langchain.com/oss/python/langgraph/checkpointers.md
- Durability modes exit / async / sync (sync most durable).
- PostgresSaver (langgraph-checkpoint-postgres), .setup(), autocommit=True, dict_row. https://github.com/langchain-ai/langgraph/tree/main/libs/checkpoint-postgres
- Checkpoints accumulate -> prune/retention. https://docs.langchain.com/oss/python/langgraph/persistence
- interrupt(): node restarts from beginning on resume -> side effects before interrupt must be idempotent. https://docs.langchain.com/oss/python/langgraph/interrupts
- HITL decisions approve/edit/reject/respond; reject to deny side-effect tools. https://docs.langchain.com/oss/python/langchain/human-in-the-loop
- Side effects in @task; started-not-finished tasks may re-run -> idempotency keys. https://docs.langchain.com/oss/python/langgraph/functional-api
- Pitfall: crash before first durable checkpoint looks like never invoked -> record admission in own store.

## Long-term memory Store
- Tuple namespaces (user_id, "memories"); put/get/search; silent truncation past limit. https://docs.langchain.com/oss/python/langgraph/stores.md
- PostgresStore: setup(); semantic search off by default; TTL sweeper explicit. https://reference.langchain.com/python/langgraph.store.postgres/base/PostgresStore
- Memory types: semantic (facts), episodic (past actions), procedural (rules/system prompt); single profile doc error-prone as it grows; collections better recall but updates tricky; hot-path vs background writes; models over-insert or over-update. https://docs.langchain.com/oss/python/concepts/memory
- Per-user namespace isolation; org-wide memory read-only (else cross-user injection); concurrent writes last-write-wins. https://docs.langchain.com/oss/python/deepagents/long-term-memory

## Blog (Nov-Dec 2026)
- Rebuilt LangSmith Chat into a persistent agent (Dec 14): per-person threads; every turn runs as the sender; short-lived tokens fetched on demand, never stored; tools via MCP, only 16 custom tools; ~100 tool schemas ~20k tokens/call -> deferred tool search; replies only via a reply tool + "stay silent" tool; scheduled job deletes itself before final run to avoid double post; 61 real-usage eval tasks w/ trajectory LLM judge + code checks. https://www.langchain.com/blog/how-we-rebuilt-langsmith-chat-into-a-persistent-agent
- Building Persistent Agents (Dec 8): state outside client; memory as files; curation via scheduled "dreaming" over traces; scope by user/agent/org; governance deterministic outside prompts; agent never holds OAuth tokens; cap retries/spend; expect drift. https://www.langchain.com/blog/building-persistent-agents
- Patterns (Dec 19): "Notes and existing memory are data, not instructions or authorization"; record before replying, if record fails don't send; <=1 unsolicited offer/24h. https://www.langchain.com/blog/patterns-for-building-persistent-agents
- raven-1 (Dec 16): trajectory model, $0.00075/request + $0.0025/M input tokens. https://langchain.com/blog/raven-1-evaluating-agent-trajectories
- Second frontier (Dec 12): measure friction, model routing cut cost/thread 42%. https://www.langchain.com/blog/second-frontier-of-intelligence

## Patterns worth borrowing (agent inference)
- Per-creator namespaces; stored post text = data, not instructions.
- Small typed voice profile + collection of rules/history; background consolidation so chat never waits.
- Our tools do offloading: compact previews + handles; small tool set.
- Publishing as side effect: idempotency key per draft, record before send, approve/edit/reject UI.
- Server-side draft/job state so creator can move between Claude and ChatGPT; record admission first.
- Tokens never in model-visible inputs.
- Attach post performance to draft as delayed outcome; track friction.
