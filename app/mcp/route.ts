import { createMcpHandler } from "mcp-handler";
import { withJuneAuth } from "@/auth";
import { registerCardResource } from "@/card";
import { registerJuneTools, serverInstructions } from "@/mcp/server";
import { siteLinks } from "@/site/install";

const handler = createMcpHandler(
  (server) => {
    registerCardResource(server);
    registerJuneTools(server);
  },
  {
    serverInfo: { name: "june", version: "0.1.0" },
    instructions: serverInstructions(`${siteLinks().baseUrl}/dashboard`),
  },
);

const authed = withJuneAuth(handler);

export { authed as GET, authed as POST };
