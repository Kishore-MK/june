import { connection } from "next/server";
import { setupMarkdown } from "@/site/docs";
import { siteLinks } from "@/site/install";

/** Agent-readable setup page. Claude reads it when a creator pastes "Set me up with June: …/setup". */
export async function GET() {
  // Read JUNE_BASE_URL per request so every deployment links to itself.
  await connection();
  return new Response(setupMarkdown(siteLinks()), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
