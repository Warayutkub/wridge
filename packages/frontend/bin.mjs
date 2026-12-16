#!/usr/bin/env node
// The `wridge` command (npm). Packed (dist/, see build.mjs) it runs lib/ with the skills, guide, pages and
// plugin next to it; in the repo it runs legacy-node/ with the repo's own files, for trying it out.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const packed = existsSync(join(HERE, "lib", "frontend.mjs"));
const root = packed ? HERE : join(HERE, "..", "..");
const version = packed
  ? JSON.parse(readFileSync(join(HERE, "package.json"), "utf8")).version
  : JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8")).version;
const { main } = await import(pathToFileURL(packed ? join(HERE, "lib", "frontend.mjs") : join(root, "legacy-node", "frontend.mjs")).href);
await main(process.argv.slice(2), { root, version, bin: fileURLToPath(import.meta.url) });
