/**
 * End-to-end smoke test against a running June server, over real HTTP with the MCP client.
 *
 * Local (dev auth):  SMOKE_URL=http://localhost:3000 tsx scripts/smoke.ts
 *   Creates a throwaway key-only creator (no June login; a dev shortcut, real creators sign up
 *   with a username and password) with a fake Monid key and uses the x-june-dev-creator header
 *   (the server must run with JUNE_DEV_AUTH=1). Monid calls fail with the fake key, which
 *   exercises the warnings path.
 * Deployed (OAuth):  SMOKE_URL=https://june.kishrex.com SMOKE_TOKEN=<access token> tsx scripts/smoke.ts
 *   Get the token by connecting June in Claude: /authorize asks for your June username and
 *   password (or a new account), then your Monid key once.
 *
 * Prints tool names and annotations, the card resource, and each tool result's shape.
 * Never prints tokens or keys.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const base = (process.env.SMOKE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const headers: Record<string, string> = {};

if (process.env.SMOKE_TOKEN) {
  headers.authorization = `Bearer ${process.env.SMOKE_TOKEN}`;
} else {
  const { upsertCreator } = await import("../src/auth/creators");
  const { id } = await upsertCreator({
    monidApiKey: `monid_live_smoke_fake_${Date.now()}`,
    xHandle: "openuidev",
    igHandle: "natgeo",
  });
  headers["x-june-dev-creator"] = id;
  console.log(`creator: ${id} (fake key, dev auth)`);
}

const short = (v: unknown, n = 400) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n)}… (${s.length} chars)` : s;
};

const client = new Client({ name: "june-smoke", version: "0.0.0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers } }),
);
console.log("connected:", short(client.getServerVersion()));

const { tools } = await client.listTools();
for (const t of tools) {
  console.log(
    `tool ${t.name}: ${short({ title: t.title, annotations: t.annotations, _meta: t._meta }, 300)}`,
  );
}

const { resources } = await client.listResources();
console.log("resources:", resources.map((r) => `${r.uri} (${r.mimeType})`).join(", "));
const card = await client.readResource({ uri: "ui://june/card.html" });
for (const c of card.contents) {
  const size = "text" in c && typeof c.text === "string" ? c.text.length : 0;
  console.log(`card: ${c.mimeType}, ${(size / 1024).toFixed(0)} KiB, _meta=${short(c._meta, 300)}`);
}

const show = await client.callTool({
  name: "june_show",
  arguments: {
    drafts: [
      {
        xText:
          "Shipped a tiny thing today: June now reads how my posts did before it suggests new ones. What should it learn next?",
        igCaption:
          "Small ship, big feeling ✨\n\nJune now checks how my posts did before suggesting new ones.\n\n#buildinpublic #creators",
        trend: "build in public",
        why: "Your launch-day posts get 2x replies when you ask a question.",
        score: 8,
      },
      {
        xText: "Hot take: the best posting schedule is the one you can keep.",
        igCaption: "The best schedule is the one you can keep. 🗓️\n\n#creatortips",
        trend: "evergreen",
        why: "Short opinions are your top performers this month.",
        score: 7,
      },
    ],
    ruleProposal: { observationKey: "x:ends_with_question", text: "End X posts with a question." },
  },
});
console.log(
  "june_show:",
  short({ isError: show.isError, structuredContent: show.structuredContent }),
);
console.log("june_show _meta keys:", Object.keys(show._meta ?? {}).join(", "));
console.log(
  "june_show openui:",
  short((show._meta as { openui?: string } | undefined)?.openui, 300),
);

const remember = await client.callTool({
  name: "june_remember",
  arguments: {
    kind: "voice",
    voice: {
      summary: "Friendly indie builder who shares small wins and asks the audience questions.",
      niche: "indie dev tools",
      tone: ["warm", "playful"],
      do: ["ask a question at the end"],
      dont: ["corporate jargon"],
      keywords: ["build in public", "indie hacker"],
      hashtags: ["buildinpublic"],
    },
  },
});
console.log("june_remember:", short({ isError: remember.isError, sc: remember.structuredContent }));

const today = await client.callTool({ name: "june_today", arguments: {} });
const sc = today.structuredContent as Record<string, unknown> | undefined;
console.log(
  "june_today:",
  short({ isError: today.isError, warnings: sc?.warnings, next: sc?.next }, 900),
);
console.log("june_today size:", JSON.stringify(sc ?? {}).length, "chars");

await client.close();
console.log("smoke: done");
process.exit(0);
