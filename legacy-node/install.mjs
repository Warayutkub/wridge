// Installing wridge from npm (D-10): the Figma plugin's one place on this computer, and (further down) the
// config files that add wridge to AI apps — for this computer (`wridge setup`) or for a project (`wridge init`).
// Nothing here runs unless a command asks for it; the MCP server only calls ensurePlugin().
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";

export const PLUGIN_FILES = ["manifest.json", "code.js", "ui.html"];
const MARKER = "wridge-version.json";

/** ~/.wridge, or WRIDGE_HOME (tests use a temp folder). The app and the npm package share it. */
export const wridgeDir = () => process.env.WRIDGE_HOME ?? join(homedir(), ".wridge");
/** The one copy of the plugin that Figma imports, whichever way wridge was installed. */
export const pluginDir = () => join(wridgeDir(), "figma-plugin");

/** -1, 0 or 1 for two "x.y.z" versions (anything after a "-" is ignored). */
export function compareVersions(a, b) {
  const parts = (v) => String(v).split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  return 0;
}

/** The version of the plugin copy in pluginDir(), or null (none, or copied before 1.12 without a marker). */
export function installedPluginVersion() {
  try {
    const v = JSON.parse(readFileSync(join(pluginDir(), MARKER), "utf8")).version;
    return typeof v === "string" && PLUGIN_FILES.every((f) => existsSync(join(pluginDir(), f))) ? v : null;
  } catch {
    return null;
  }
}

/** Copies this package's plugin into pluginDir() (always: the `plugin` command asks for it). Returns the manifest path. */
export function copyPlugin(root, version) {
  const from = join(root, "figma-plugin");
  const to = pluginDir();
  const missing = PLUGIN_FILES.filter((f) => !existsSync(join(from, f)));
  if (missing.length) throw new Error(`The plugin files are missing from this package (${missing.join(", ")}).`);
  mkdirSync(to, { recursive: true });
  for (const f of PLUGIN_FILES) copyFileSync(join(from, f), join(to, f));
  writeFileSync(join(to, MARKER), `${JSON.stringify({ version }, null, 2)}\n`);
  return join(to, "manifest.json");
}

/**
 * Keeps the plugin copy current when wridge starts: writes it when it is missing or older than this package,
 * never older over newer (a project can pin an older wridge than the one installed for the computer).
 * Figma reads the files at the place it imported them from, so reopening the plugin picks up the update.
 * Returns "copied" or "current".
 */
export function ensurePlugin(root, version) {
  const have = installedPluginVersion();
  if (have && compareVersions(have, version) >= 0) return "current";
  copyPlugin(root, version);
  return "copied";
}

// ---- AI apps on this computer (`wridge setup`) ----
// Each app keeps its MCP servers in a JSON file; wridge only ever adds, changes or removes its own "wridge"
// entry. The first change backs the file up next to it (<file>.wridge-backup); a file that isn't plain JSON
// (comments, a typo) is left alone and the page shows what to paste instead.

const setupHome = () => process.env.WRIDGE_SETUP_HOME ?? homedir(); // tests point it at a temp folder

/** The AI apps wridge can add itself to, with their user-wide config files. */
export function aiApps({ platform = process.platform } = {}) {
  const home = setupHome();
  const appData = process.env.WRIDGE_SETUP_HOME ? join(home, "AppData", "Roaming") : (process.env.APPDATA ?? join(home, "AppData", "Roaming"));
  const support = platform === "win32" ? appData : platform === "darwin" ? join(home, "Library", "Application Support") : join(home, ".config");
  const apps = [
    // the desktop app's Code tab reads this file too
    { id: "claude-code", name: "Claude Code", file: join(home, ".claude.json"), key: "mcpServers", typed: true, found: existsSync(join(home, ".claude.json")) || existsSync(join(home, ".claude")) },
    { id: "cursor", name: "Cursor", file: join(home, ".cursor", "mcp.json"), key: "mcpServers", typed: false, found: existsSync(join(home, ".cursor")) },
    { id: "vscode", name: "VS Code", file: join(support, "Code", "User", "mcp.json"), key: "servers", typed: true, found: existsSync(join(support, "Code", "User")) },
  ];
  if (platform !== "linux") apps.push({ id: "claude-desktop", name: "Claude Desktop", file: join(support, "Claude", "claude_desktop_config.json"), key: "mcpServers", typed: false, found: existsSync(join(support, "Claude")) });
  return apps;
}

/** Where this wridge runs from: "npx" (npx's cache), "project" (a project's node_modules), or "installed" (global). */
export function installKind(bin, cwd = process.cwd()) {
  if (/[\\/]_npx[\\/]/.test(bin)) return "npx";
  if (bin.startsWith(join(cwd, "node_modules") + sep)) return "project";
  return "installed";
}

/**
 * How AI apps on this computer start this wridge. Installed (npm install -g): this Node and this bin.mjs by
 * full path, so it needs no PATH (apps opened from the Dock on a Mac don't get the shell's PATH) and no
 * `cmd /c` on Windows; `npm update -g` keeps the path. Run from npx's cache (which can be cleared) or from a
 * project's node_modules (not a place for the whole computer): npx itself.
 */
export function userCommand({ bin, execPath = process.execPath, platform = process.platform, cwd = process.cwd() }) {
  if (installKind(bin, cwd) === "installed") return { command: execPath, args: [bin] };
  if (platform === "win32") return { command: "cmd", args: ["/c", "npx", "-y", "@warayut/wridge"] };
  const npx = join(dirname(execPath), "npx");
  return { command: existsSync(npx) ? npx : "npx", args: ["-y", "@warayut/wridge"] };
}

/** { data } (an empty object for a missing or empty file) or { error, code } — never throws. code: read | not-json | not-object */
export function readConfig(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    return err.code === "ENOENT" ? { data: {} } : { error: `couldn't read it (${err.code ?? err.message})`, code: "read" };
  }
  if (!text.trim()) return { data: {} };
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" && !Array.isArray(data) ? { data } : { error: "it isn't a JSON object", code: "not-object" };
  } catch {
    return { error: "it isn't plain JSON (comments or a typo?)", code: "not-json" };
  }
}

/** Write next to the file, then swap it in: a crash never leaves half a config. */
function writeConfig(file, data, { backup = true } = {}) {
  mkdirSync(dirname(file), { recursive: true });
  if (backup && existsSync(file) && !existsSync(`${file}.wridge-backup`)) copyFileSync(file, `${file}.wridge-backup`);
  const tmp = `${file}.wridge-tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(tmp, file);
}

const entryFor = (app, cmd) => (app.typed ? { type: "stdio", command: cmd.command, args: cmd.args } : { command: cmd.command, args: cmd.args });
const sameCommand = (entry, cmd) => entry.command === cmd.command && JSON.stringify(entry.args ?? []) === JSON.stringify(cmd.args);

/**
 * What an app has now: "off", "on" (this wridge), "app" (the wridge app, over http), "other" (wridge started
 * some other way, e.g. npx or another copy) or "unreadable". `detail` says what the entry runs.
 */
export function appState(app, cmd) {
  const { data, error, code } = readConfig(app.file);
  if (error) return { status: "unreadable", detail: error, reason: code };
  const servers = data[app.key];
  const entry = servers && typeof servers === "object" ? servers.wridge : undefined;
  if (!entry || typeof entry !== "object") return { status: "off" };
  if (entry.url || entry.type === "http") return { status: "app", detail: String(entry.url ?? "") };
  return { status: sameCommand(entry, cmd) ? "on" : "other", detail: [entry.command, ...(entry.args ?? [])].join(" ") };
}

/** The JSON to paste by hand when a file can't be changed for you. */
export function snippetFor(app, cmd) {
  return JSON.stringify({ [app.key]: { wridge: entryFor(app, cmd) } }, null, 2);
}

/** Adds (or repoints) the "wridge" entry; everything else in the file stays as it was. */
export function addToApp(app, cmd) {
  const { data, error } = readConfig(app.file);
  if (error) throw new Error(`${app.file}: ${error} — left it untouched`);
  if (data[app.key] !== undefined && (typeof data[app.key] !== "object" || Array.isArray(data[app.key]) || data[app.key] === null)) {
    throw new Error(`${app.file}: "${app.key}" isn't an object — left it untouched`);
  }
  data[app.key] ??= {};
  data[app.key].wridge = entryFor(app, cmd);
  writeConfig(app.file, data);
}

/** Takes out only the "wridge" entry. Returns false when there was none. */
export function removeFromApp(app) {
  const { data, error } = readConfig(app.file);
  if (error) throw new Error(`${app.file}: ${error} — left it untouched`);
  const servers = data[app.key];
  if (!servers || typeof servers !== "object" || !("wridge" in servers)) return false;
  delete servers.wridge;
  writeConfig(app.file, data);
  return true;
}

// ---- a project (`wridge init`) ----
// The files go into git, so a teammate on Windows or macOS gets the same ones: they start `node` with the
// project's own copy (a devDependency), never `npx` (which needs `cmd /c` on Windows and breaks on macOS).
const BIN_IN_PROJECT = "node_modules/@warayut/wridge/bin.mjs";
export const PROJECT_APPS = [
  // Claude Code starts project servers in the project folder; it asks once before using them
  { id: "claude-code", name: "Claude Code", file: ".mcp.json", key: "mcpServers", entry: { type: "stdio", command: "node", args: [BIN_IN_PROJECT] } },
  // Cursor: ${workspaceFolder} is the folder that holds .cursor/
  { id: "cursor", name: "Cursor", file: ".cursor/mcp.json", key: "mcpServers", entry: { command: "node", args: [`\${workspaceFolder}/${BIN_IN_PROJECT}`] } },
  // VS Code: cwd is the workspace folder anyway; said so for older versions
  { id: "vscode", name: "VS Code", file: ".vscode/mcp.json", key: "servers", entry: { type: "stdio", command: "node", args: [BIN_IN_PROJECT], cwd: "${workspaceFolder}" } },
];

/** The apps a project seems to use (their folders or files), or Claude Code when there is no sign of any. */
export function detectProjectApps(dir) {
  const has = (p) => existsSync(join(dir, p));
  const found = [];
  if (has(".mcp.json") || has(".claude") || has("CLAUDE.md")) found.push("claude-code");
  if (has(".cursor")) found.push("cursor");
  if (has(".vscode")) found.push("vscode");
  return found.length ? found : ["claude-code"];
}

/** Runs npm in `dir` (shown in the terminal). Resolves its exit code. */
export function runNpm(args, dir) {
  // npm is npm.cmd on Windows, which only a shell can start; every word here is ours, never the user's
  const child = process.platform === "win32"
    ? spawn(`npm ${args.join(" ")}`, { cwd: dir, stdio: "inherit", shell: true })
    : spawn("npm", args, { cwd: dir, stdio: "inherit" });
  return new Promise((resolve) => {
    child.on("error", () => resolve(1));
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

/**
 * Sets a project up: wridge as an exact devDependency (one version for the whole team), and the chosen
 * apps' project config files. Returns what it wrote. `install: false` skips npm (tests).
 */
export async function initProject({ dir, apps, version, install = true }) {
  if (!existsSync(join(dir, "package.json"))) {
    throw new Error("This folder has no package.json. Run `npm init -y` first, or use `wridge setup` to add wridge for your whole computer instead.");
  }
  if (install) {
    const code = await runNpm(["install", "--save-dev", "--save-exact", `@warayut/wridge@${version}`], dir);
    if (code !== 0) throw new Error(`npm install failed (exit ${code}); nothing else was changed.`);
  }
  const written = [];
  for (const app of PROJECT_APPS.filter((a) => apps.includes(a.id))) {
    const file = join(dir, app.file);
    const { data, error } = readConfig(file);
    if (error) {
      written.push({ ...app, error: `${error} — left it untouched. Add this yourself:\n${JSON.stringify({ [app.key]: { wridge: app.entry } }, null, 2)}` });
      continue;
    }
    data[app.key] = { ...(data[app.key] && typeof data[app.key] === "object" ? data[app.key] : {}), wridge: app.entry };
    writeConfig(file, data, { backup: false }); // git keeps the old one
    written.push(app);
  }
  return written;
}
