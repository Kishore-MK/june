/**
 * Static server for the visual harness. One port, two origins: the host page on
 * http://localhost:PORT and the sandbox proxy on http://127.0.0.1:PORT, so the card runs
 * cross-origin from the host as it does in Claude. The sandbox page gets the CSP header the MCP
 * Apps spec says hosts build from the resource's `_meta.ui.csp` (apps.mdx, "CSP Construction").
 *
 * Standalone: node tests/visual/serve.mjs   (PORT=8080 by default)
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const dist = join(here, "..", "..", "ui", "dist", "harness");
const card = join(here, "..", "..", "ui", "dist", "card.html");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json",
};

function domains(list) {
  return (Array.isArray(list) ? list : []).filter(
    (d) => typeof d === "string" && !/[;\r\n'" ]/.test(d),
  );
}

/** The spec's CSP for a UI resource (no unsafe-eval: what a strict host would send). */
export function cspHeader(csp) {
  const res = domains(csp?.resourceDomains).join(" ");
  const connect = domains(csp?.connectDomains).join(" ");
  return [
    "default-src 'none'",
    `script-src 'self' 'unsafe-inline' ${res}`,
    `style-src 'self' 'unsafe-inline' ${res}`,
    `connect-src 'self' ${connect}`,
    `img-src 'self' data: ${res}`,
    `font-src 'self' ${res}`,
    `media-src 'self' data: ${res}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ]
    .map((d) => d.trim())
    .join("; ");
}

export function startServer(port = Number(process.argv[2] ?? process.env.PORT) || 8080) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const headers = { "cache-control": "no-store" };
    try {
      if (url.pathname === "/card.html") {
        res.writeHead(200, { ...headers, "content-type": TYPES[".html"] });
        res.end(await readFile(card));
        return;
      }
      if (url.pathname === "/sandbox.html") {
        let csp;
        try {
          csp = JSON.parse(url.searchParams.get("csp") ?? "null");
        } catch {
          csp = null;
        }
        res.writeHead(200, {
          ...headers,
          "content-type": TYPES[".html"],
          "content-security-policy": cspHeader(csp),
        });
        res.end(await readFile(join(dist, "sandbox.html")));
        return;
      }
      const path = url.pathname === "/" ? "/index.html" : url.pathname;
      const file = normalize(join(dist, path));
      if (!file.startsWith(dist)) throw new Error("outside dist");
      const type = TYPES[extname(file)] ?? "application/octet-stream";
      res.writeHead(200, { ...headers, "content-type": type });
      res.end(await readFile(file));
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    }
  });
  return new Promise((resolve) => server.listen(port, "0.0.0.0", () => resolve(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = await startServer();
  const { port } = server.address();
  console.log(`harness: http://localhost:${port}/?theme=light&w=390&scenario=rule`);
}
