import { connection } from "next/server";
import { llmsTxt } from "@/site/docs";
import { siteLinks } from "@/site/install";

export async function GET() {
  // Read JUNE_BASE_URL per request so every deployment links to itself.
  await connection();
  return new Response(llmsTxt(siteLinks()), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
