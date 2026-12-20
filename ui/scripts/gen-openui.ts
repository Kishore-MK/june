// Regenerates src/card/generated/openui.ts (the committed OpenUI prompt + JSON schema).
// Run in Docker: scripts/dc npx tsx ui/scripts/gen-openui.ts
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildOpenUIArtifacts,
  GENERATED_MODULE_PATH,
  renderGeneratedModule,
} from "../src/openui-artifacts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = resolve(root, GENERATED_MODULE_PATH);
const artifacts = buildOpenUIArtifacts();

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, renderGeneratedModule(artifacts));
execFileSync(resolve(root, "node_modules/.bin/biome"), ["format", "--write", out], {
  cwd: root,
  stdio: "inherit",
});
console.log(
  `wrote ${GENERATED_MODULE_PATH}: prompt ${artifacts.prompt.length} chars, ` +
    `${Object.keys(artifacts.schema.$defs ?? {}).length} schema defs`,
);
