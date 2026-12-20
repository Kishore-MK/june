import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Builds the visual harness host (index.html) and sandbox proxy (sandbox.html) into
// ui/dist/harness. The card itself is ui/dist/card.html from `npm run build:ui`.
export default defineConfig({
  root: fileURLToPath(new URL("./host", import.meta.url)),
  base: "./",
  resolve: { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } },
  build: {
    // Inside ui/dist: already ignored by git, biome and tsc.
    outDir: fileURLToPath(new URL("../../ui/dist/harness", import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL("./host/index.html", import.meta.url)),
        sandbox: fileURLToPath(new URL("./host/sandbox.html", import.meta.url)),
      },
    },
  },
});
