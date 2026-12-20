// Card workstream (feat/card-ui) replaces this with the OpenUI renderer + ext-apps App bridge.
import { createRoot } from "react-dom/client";

const el = document.getElementById("root");
if (el) createRoot(el).render(<p>June card</p>);
