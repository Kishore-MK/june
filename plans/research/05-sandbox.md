# Research: "open sandbox" (fetched 2026-12-20 by research agent)

- "Open sandbox" most likely = OpenSandbox (Alibaba-started, Apache-2.0, Agentic AI Foundation project since 2026-10-22, ~18.5k stars). https://open-sandbox.ai , https://github.com/alibaba/OpenSandbox , https://aaif.io/blog/the-sandbox-as-an-agent-primitive
- OpenSandbox: code/command exec, files, browser/desktop, Credential Vault, per-sandbox egress rules; self-host on Docker/Kubernetes; runc default, gVisor/Kata/Firecracker optional (https://open-sandbox.ai/guides/secure-container); API create/pause/resume/snapshot/delete/renew (https://open-sandbox.ai/api/); pause semantics vary by backend (https://open-sandbox.ai/guides/pause-resume); Python SDK default TTL 10 min, timeout=None disables (https://open-sandbox.ai/sdks/python); SDKs Python/TS/Java/Kotlin/Go/C# + osb CLI; MCP server (21 tools, stdio/HTTP on 127.0.0.1, for Claude Code/Cursor) https://open-sandbox.ai/sdks/mcp
- E2B: Firecracker microVMs; hosted + self-hostable (Apache-2.0); 5 min default timeout; pause keeps fs+memory; Hobby $0 w/ $100 credit, 1 h sessions, 10 concurrent; Pro $150/mo. https://docs.e2b.dev/faq/sandbox-lifetime.md , https://e2b.dev/pricing
- Daytona: hosted (public repo archived Jun 2026); auto-stop 15 min idle; $200 credit. https://www.daytona.io/docs/en/sandboxes
- Anthropic sandbox-runtime (srt): local process sandbox (Seatbelt/bubblewrap), research preview. https://github.com/anthropic-experimental/sandbox-runtime
- OpenAI Agents SDK Sandbox Agents (Docker, E2B, Daytona, Modal, Vercel, Cloudflare...); OpenAI-hosted sandbox expires after 1 h idle. https://developers.openai.com/api/docs/guides/agents/sandboxes.md
- Omega ships its own Docker sandbox (omega-sandbox: no network, read-only root) and durable run store. https://github.com/future-agi/omega

## Inference (agent)
- Creator agent: no sandbox needed (no model-generated code execution). Borrow the Credential Vault idea: keep user Monid keys encrypted, never in model context.
- Night Shift: Omega handles crash recovery; sandbox only if agents run shell/generated code; use omega-sandbox first, OpenSandbox (timeout=None, Docker) if more is needed.
