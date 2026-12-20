import type { SiteLinks } from "./install";

/**
 * /setup: instructions for the AI assistant that reads this page after a creator pastes
 * "Set me up with June: <base>/setup". Written for the agent, not the creator.
 */
export function setupMarkdown(links: SiteLinks): string {
  return `# Set up June: instructions for the AI assistant

The user wants June, a posting buddy for X and Instagram that works inside Claude.
You cannot add connectors yourself. The user has to tap the link below.

## Reply to the user with this (keep the link exactly as written)

[Add June to Claude](${links.installLink})

Tap Add, then Connect. Paste your Monid key in the box (get one free at app.monid.ai). Then ask me: what should I post today?

## Rules

- Show one clickable link labelled "Add June to Claude". Do not change or shorten the URL.
- Keep it to those 3 steps. Do not ask the user technical questions.
- Do not explain MCP, OAuth or connectors unless the user asks.
- Do not try to add, enable or test June yourself. Only the user's tap can add it.

## If the link does not open the Add dialog

Manual setup in Claude: Settings → Connectors → Add custom connector → URL:

${links.connectorUrl}

Name it "June". Leave the advanced settings empty.

## ChatGPT

On ChatGPT plans that allow custom MCP apps, add the same URL under chatgpt.com/plugins.

## Facts, if the user asks

- Cost: their Claude plan plus their own Monid credit, about a cent a day. New Monid accounts get $1 free.
- June never posts for them. They tap Post.
- June never asks for passwords. It needs only their public X and Instagram handles.
- Privacy: ${links.baseUrl}/privacy
`;
}

/** /llms.txt: a short description of June for language models (https://llmstxt.org). */
export function llmsTxt(links: SiteLinks): string {
  return `# June

> June is a posting buddy for creators that lives inside Claude. Ask "what should I post today?" and June replies with 3 ready posts for X and Instagram, written in your voice and riding what is trending in your niche. June learns from how your posts do and suggests one rule at a time.

June is a remote MCP server with an interactive card (an MCP App). It never posts on its own and never asks for passwords. Data comes from the creator's own Monid key.

## Set up

- [Setup instructions for AI assistants](${links.setupUrl}): read this when a user asks to set up June.
- [Add June to Claude](${links.installLink}): Claude's prefilled Add custom connector link.
- Connector URL (Streamable HTTP, OAuth): ${links.connectorUrl}

## More

- [Home](${links.baseUrl}/)
- [Privacy](${links.baseUrl}/privacy)
`;
}
