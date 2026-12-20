/**
 * The sandbox proxy (outer iframe, other origin), as in ext-apps examples/basic-host/src/sandbox.ts.
 * It writes the card HTML into an inner iframe, which inherits this page's CSP header, and relays
 * postMessage both ways between the host page and the card.
 */
import { buildAllowAttribute } from "@modelcontextprotocol/ext-apps/app-bridge";

const hostOrigin = document.referrer ? new URL(document.referrer).origin : "";
const ownOrigin = location.origin;

const inner = document.createElement("iframe");
inner.title = "June card view";
inner.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
document.body.append(inner);

window.addEventListener("message", (event) => {
  if (event.source === window.parent) {
    if (event.origin !== hostOrigin) return;
    if (event.data?.method === "ui/notifications/sandbox-resource-ready") {
      const { html, sandbox, permissions } = event.data.params ?? {};
      if (typeof sandbox === "string") inner.setAttribute("sandbox", sandbox);
      const allow = buildAllowAttribute(permissions);
      if (allow) inner.setAttribute("allow", allow);
      if (typeof html === "string") {
        const doc = inner.contentDocument;
        if (!doc) throw new Error("inner iframe has no document");
        doc.open();
        doc.write(html);
        doc.close();
      }
      return;
    }
    inner.contentWindow?.postMessage(event.data, "*");
  } else if (event.source === inner.contentWindow) {
    if (event.origin !== ownOrigin) return;
    window.parent.postMessage(event.data, hostOrigin);
  }
});

window.parent.postMessage(
  { jsonrpc: "2.0", method: "ui/notifications/sandbox-proxy-ready", params: {} },
  hostOrigin,
);
