// Builds the npm package `@warayut/wridge` into packages/frontend/dist/ from the repo's own files:
//   lib/          the Node engine modules frontend.mjs needs (legacy-node/, found by following imports)
//   skills/       the 18 frontend skills, with the app-only text cut out (editionText)
//   AI_GUIDE.md   the frontend guide
//   web/          the dashboard and skills pages + the UI kit, fonts, animations and the stickers they use
//   figma-plugin/ manifest.json, code.js (built from code.ts here), ui.html
//   bin.mjs, package.json (version = the app's), README.md, LICENSE
// Run: node packages/frontend/build.mjs     then: cd packages/frontend/dist && npm pack --dry-run
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const ENGINE = join(REPO, "legacy-node");
const DIST = join(HERE, "dist");
const { editionText } = await import(pathToFileURL(join(ENGINE, "skills.mjs")).href);
const { FRONTEND_SKILLS } = await import(pathToFileURL(join(ENGINE, "editions.mjs")).href);

const version = JSON.parse(readFileSync(join(REPO, "src-tauri", "tauri.conf.json"), "utf8")).version;
const engineDeps = JSON.parse(readFileSync(join(ENGINE, "package.json"), "utf8")).dependencies;
const warnings = [];
const write = (rel, text) => {
  mkdirSync(dirname(join(DIST, rel)), { recursive: true });
  writeFileSync(join(DIST, rel), text);
};
const copy = (from, rel) => {
  mkdirSync(dirname(join(DIST, rel)), { recursive: true });
  copyFileSync(from, join(DIST, rel));
};

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// ---- lib: frontend.mjs and every module it imports, relative imports followed, packages collected ----
const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*"([^"]+)"|import\(\s*"([^"]+)"\s*\)/g;
const packages = new Set();
const seen = new Set();
(function follow(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const text = readFileSync(join(ENGINE, file), "utf8");
  for (const m of text.matchAll(IMPORT)) {
    const spec = m[1] ?? m[2];
    if (spec.startsWith("node:")) continue;
    if (spec.startsWith("./")) follow(spec.slice(2));
    else if (spec.startsWith("../")) throw new Error(`${file} imports ${spec}, outside legacy-node`);
    else packages.add(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
  }
})("frontend.mjs");
for (const file of seen) copy(join(ENGINE, file), `lib/${file}`);
for (const banned of ["tools-app.mjs", "index.mjs"]) if (seen.has(banned)) throw new Error(`${banned} must not be in the package`);
if ([...seen].some((f) => f.startsWith("codegraph/"))) throw new Error("the code graph must not be in the package");

// ---- skills and the guide, frontend text only ----
const skillFiles = readdirSync(join(REPO, "skills")).filter((f) => f.endsWith(".md"));
for (const name of FRONTEND_SKILLS) {
  const file = skillFiles.find((f) => new RegExp(`^name:\\s*${name}\\s*$`, "m").test(readFileSync(join(REPO, "skills", f), "utf8")));
  if (!file) throw new Error(`skill ${name} not found`);
  write(`skills/${file}`, editionText(readFileSync(join(REPO, "skills", file), "utf8"), "frontend"));
}
write("AI_GUIDE.md", editionText(readFileSync(join(REPO, "AI_GUIDE.md"), "utf8"), "frontend"));

// ---- web: the pages this edition serves (frontend.mjs PAGES) and what they load ----
const WEB = join(REPO, "web");
const pages = ["dashboard.html", "skills.html", "404.html", "setup.html"];
const kit = ["ui.css", "ui.js", "fonts.css", "app-icons.js"];
for (const f of pages) write(`web/${f}`, editionText(readFileSync(join(WEB, f), "utf8"), "frontend"));
for (const f of kit) copy(join(WEB, f), `web/${f}`);
cpSync(join(WEB, "fonts"), join(DIST, "web", "fonts"), { recursive: true });
cpSync(join(WEB, "lottie"), join(DIST, "web", "lottie"), { recursive: true });
// the Lottie player ui.js loads (/vendor/lottie.min.js), one file instead of the whole lottie-web package
copy(join(ENGINE, "node_modules", "lottie-web", "build", "player", "lottie.min.js"), "web/vendor/lottie.min.js");
copy(join(ENGINE, "node_modules", "lottie-web", "LICENSE.md"), "web/vendor/lottie-web-LICENSE.md");
// stickers: only the moods the shipped pages and ui.js name (the full set is several MB)
const shipped = [...pages, ...kit].map((f) => readFileSync(join(DIST, "web", f), "utf8")).join("\n");
for (const f of readdirSync(join(WEB, "stickers"))) {
  const mood = f.replace(/\.png$/, "");
  if (new RegExp(`['"/]${mood}['".]`).test(shipped)) copy(join(WEB, "stickers", f), `web/stickers/${f}`);
}

// ---- the Figma plugin, built from code.ts ----
const PLUGIN = join(REPO, "figma-plugin");
execFileSync(process.execPath, [join(PLUGIN, "node_modules", "typescript", "bin", "tsc"), "-p", join(PLUGIN, "tsconfig.json")], { stdio: "inherit" });
for (const f of ["manifest.json", "code.js", "ui.html"]) copy(join(PLUGIN, f), `figma-plugin/${f}`);
const pluginVersion = /PLUGIN_VERSION = '([^']+)'/.exec(readFileSync(join(PLUGIN, "code.ts"), "utf8"))?.[1];
if (pluginVersion !== version) warnings.push(`figma-plugin/code.ts says ${pluginVersion}, the app ${version}`);

// ---- bin, package.json, README, LICENSE ----
// LF: a "#!/usr/bin/env node\r" shebang fails on macOS and Linux (a Windows checkout may have CRLF)
write("bin.mjs", readFileSync(join(HERE, "bin.mjs"), "utf8").replace(/\r\n/g, "\n"));
copy(join(HERE, "README.md"), "README.md");
copy(join(REPO, "LICENSE"), "LICENSE");
const dependencies = Object.fromEntries([...packages].sort().map((p) => {
  if (!engineDeps[p]) throw new Error(`${p} is imported but not in legacy-node/package.json`);
  return [p, engineDeps[p]];
}));
write("package.json", `${JSON.stringify({
  name: "@warayut/wridge", // npm refused the plain name "wridge" (too close to "write")
  version,
  description: "Figma for AI: lets Claude Code, Cursor and other MCP apps read and build your Figma designs, with design and frontend-code skills.",
  type: "module",
  bin: { wridge: "bin.mjs" }, // the command stays `wridge`
  publishConfig: { access: "public" },
  engines: { node: ">=20" },
  license: "SEE LICENSE IN LICENSE",
  homepage: "https://github.com/Warayutkub/wridge#readme",
  repository: { type: "git", url: "git+https://github.com/Warayutkub/wridge.git", directory: "packages/frontend" },
  bugs: { url: "https://github.com/Warayutkub/wridge/issues" },
  keywords: ["figma", "figma-plugin", "mcp", "model-context-protocol", "ai", "claude", "cursor", "design", "frontend"],
  files: ["bin.mjs", "lib", "skills", "AI_GUIDE.md", "web", "figma-plugin", "README.md", "LICENSE"],
  dependencies,
}, null, 2)}\n`);

// ---- summary ----
const size = (dir) => readdirSync(dir).reduce((n, f) => {
  const p = join(dir, f);
  return n + (statSync(p).isDirectory() ? size(p) : statSync(p).size);
}, 0);
console.log(`wridge (npm) ${version} → ${relative(REPO, DIST)} (${(size(DIST) / 1024 / 1024).toFixed(2)} MB unpacked)`);
console.log(`  lib: ${seen.size} modules · skills: ${FRONTEND_SKILLS.length} · deps: ${Object.keys(dependencies).join(", ")}`);
for (const w of warnings) console.log(`  ⚠ ${w}`);
if (existsSync(join(DIST, "lib", "codegraph"))) throw new Error("codegraph leaked into lib/");
