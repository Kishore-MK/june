import { createMcpHandler } from "mcp-handler";
import { withJuneAuth } from "@/auth";
import { registerCardResource } from "@/card";
import { registerJuneTools, SERVER_INSTRUCTIONS } from "@/mcp/server";

const handler = createMcpHandler(
  (server) => {
    registerCardResource(server);
    registerJuneTools(server);
  },
  { serverInfo: { name: "june", version: "0.1.0" }, instructions: SERVER_INSTRUCTIONS },
);

const authed = withJuneAuth(handler);

export { authed as GET, authed as POST };
