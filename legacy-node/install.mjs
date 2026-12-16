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
// Any app that runs MCP servers can start wridge: it needs a name, a command and its args. The apps below are
// the ones wridge knows how to add itself to (one row each: where the user-wide config lives, the key, how an
// entry looks); any other app gets the same values to paste (genericSetup). wridge only ever adds, changes or
// removes its own "wridge" entry. The first change backs the file up next to it (<file>.wridge-backup); a file
// wridge can't safely change (comments, a typo) is left alone and the page shows what to paste instead.

const setupHome = () => process.env.WRIDGE_SETUP_HOME ?? homedir(); // tests point it at a temp folder

/** The folders apps keep their settings in: home, %APPDATA% (Windows), Application Support (macOS), ~/.config. */
function places(platform) {
  const home = setupHome();
  const test = !!process.env.WRIDGE_SETUP_HOME;
  const appData = test ? join(home, "AppData", "Roaming") : (process.env.APPDATA ?? join(home, "AppData", "Roaming"));
  const xdg = test ? join(home, ".config") : (process.env.XDG_CONFIG_HOME ?? join(home, ".config"));
  const support = platform === "win32" ? appData : platform === "darwin" ? join(home, "Library", "Application Support") : xdg;
  return { platform, home, appData, support, xdg, env: (name) => (test ? undefined : process.env[name]) };
}

const codexDir = (p) => p.env("CODEX_HOME") ?? join(p.home, ".codex");
const copilotDir = (p) => p.env("COPILOT_HOME") ?? join(p.home, ".copilot");
const kiroDir = (p) => p.env("KIRO_HOME") ?? join(p.home, ".kiro");
const devinDir = (p) => join(p.platform === "win32" ? p.appData : p.xdg, "devin");
const windsurfDir = (p) => join(p.home, ".codeium", "windsurf");

// how an entry looks
const plain = (cmd) => ({ command: cmd.command, args: cmd.args });
const typed = (cmd) => ({ type: "stdio", command: cmd.command, args: cmd.args });

/** The apps wridge adds itself to. `found`: paths that exist once the app has been used on this computer. */
export const APP_LIST = [
  // the Claude desktop app's Code tab reads this file too
  { id: "claude-code", name: "Claude Code", file: (p) => join(p.home, ".claude.json"), key: "mcpServers", entry: typed, found: (p) => [join(p.home, ".claude.json"), join(p.home, ".claude")] },
  { id: "claude-desktop", name: "Claude Desktop", platforms: ["win32", "darwin"], file: (p) => join(p.support, "Claude", "claude_desktop_config.json"), key: "mcpServers", entry: plain, found: (p) => [join(p.support, "Claude")] },
  { id: "cursor", name: "Cursor", file: (p) => join(p.home, ".cursor", "mcp.json"), key: "mcpServers", entry: plain, found: (p) => [join(p.home, ".cursor")] },
  { id: "vscode", name: "VS Code", file: (p) => join(p.support, "Code", "User", "mcp.json"), key: "servers", entry: typed, found: (p) => [join(p.support, "Code", "User")] },
  // TOML; CODEX_HOME moves the folder
  { id: "codex", name: "Codex", format: "toml", file: (p) => join(codexDir(p), "config.toml"), key: "mcp_servers", entry: plain, found: (p) => [codexDir(p)] },
  // the IDE and the agy CLI share one file (~/.gemini is also Gemini CLI's: detect each by its own files)
  { id: "antigravity", name: "Antigravity", file: (p) => join(p.home, ".gemini", "config", "mcp_config.json"), key: "mcpServers", entry: plain, found: (p) => [join(p.home, ".gemini", "config"), join(p.home, ".gemini", "antigravity")] },
  { id: "gemini-cli", name: "Gemini CLI", file: (p) => join(p.home, ".gemini", "settings.json"), key: "mcpServers", entry: plain, found: (p) => [join(p.home, ".gemini", "settings.json")] },
  // VS Code is moving its user-wide MCP list to this file too; COPILOT_HOME moves the folder
  { id: "copilot-cli", name: "GitHub Copilot CLI", file: (p) => join(copilotDir(p), "mcp-config.json"), key: "mcpServers", entry: (cmd) => ({ type: "local", command: cmd.command, args: cmd.args, tools: ["*"] }), found: (p) => [copilotDir(p)] },
  // Windsurf is now Devin Desktop: its own file when that folder exists, else the older Windsurf file it still reads
  { id: "windsurf", name: "Windsurf (Devin Desktop)", file: (p) => (existsSync(devinDir(p)) || !existsSync(windsurfDir(p)) ? join(devinDir(p), "mcp_config.json") : join(windsurfDir(p), "mcp_config.json")), key: "mcpServers", entry: plain, found: (p) => [devinDir(p), windsurfDir(p)] },
  { id: "kiro", name: "Kiro", file: (p) => join(kiroDir(p), "settings", "mcp.json"), key: "mcpServers", entry: plain, found: (p) => [kiroDir(p)] },
  { id: "lm-studio", name: "LM Studio", file: (p) => join(p.home, ".lmstudio", "mcp.json"), key: "mcpServers", entry: plain, found: (p) => [join(p.home, ".lmstudio")] },
];
// Apps wridge can't safely change for you (a list in YAML, a shape that differs between versions, a path the
// docs don't pin down) — Zed, Cline, Continue, Goose, opencode and the rest — use genericSetup's values.

/** The apps for this computer, with their files and whether each has been used here. */
export function aiApps({ platform = process.platform } = {}) {
  const p = places(platform);
  return APP_LIST.filter((a) => !a.platforms || a.platforms.includes(platform)).map((a) => ({
    id: a.id,
    name: a.name,
    file: a.file(p),
    key: a.key,
    format: a.format ?? "json",
    entry: a.entry,
    found: a.found(p).some((f) => existsSync(f)),
  }));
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

/** The command line an entry runs, whichever way the app spells it (args apart, or one array). */
function commandOf(entry) {
  if (Array.isArray(entry.command)) return entry.command.map(String);
  return [String(entry.command ?? ""), ...(Array.isArray(entry.args) ? entry.args.map(String) : [])];
}
const sameCommand = (entry, cmd) => JSON.stringify(commandOf(entry)) === JSON.stringify([cmd.command, ...cmd.args]);

// ---- TOML (Codex): only the [mcp_servers.wridge] table is read or written, line by line ----
const TOML_WRIDGE = /^\s*\[\s*mcp_servers\s*\.\s*(?:wridge|"wridge")\s*[\].]/;
const TOML_INLINE = /^\s*(?:mcp_servers\s*\.\s*)?(?:wridge|"wridge")\s*[.=]/; // wridge = {…} or a dotted key: left alone
function tomlTable(text) {
  const lines = text.split(/\r?\n/);
  let start = -1;
  let end = lines.length;
  let inline = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\[/.test(lines[i])) {
      if (TOML_WRIDGE.test(lines[i])) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        end = i;
        break;
      }
    } else if (start < 0 && TOML_INLINE.test(lines[i])) inline = true;
  }
  return { lines, start, end: start < 0 ? -1 : end, inline };
}
const tomlValue = (line, key) => {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`).exec(line);
  if (!m) return undefined;
  try {
    return JSON.parse(m[1].replace(/^'(.*)'$/, (_, v) => JSON.stringify(v))); // "basic" and 'literal' strings, one-line arrays
  } catch {
    return null;
  }
};
function readToml(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    return err.code === "ENOENT" ? { text: "", entry: undefined } : { error: `couldn't read it (${err.code ?? err.message})`, code: "read" };
  }
  const t = tomlTable(text);
  if (t.inline) return { error: "wridge is set up in a way wridge doesn't change (an inline table)", code: "not-json" };
  if (t.start < 0) return { text, entry: undefined };
  const entry = {};
  for (const line of t.lines.slice(t.start + 1, t.end)) {
    for (const key of ["command", "args", "url"]) {
      const v = tomlValue(line, key);
      if (v !== undefined) entry[key] = v;
    }
  }
  return { text, entry };
}
function writeToml(file, text, entry) {
  const t = tomlTable(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const table = entry ? ["[mcp_servers.wridge]", `command = ${JSON.stringify(entry.command)}`, `args = ${JSON.stringify(entry.args)}`] : [];
  let lines = t.lines;
  if (t.start >= 0) {
    lines = [...lines.slice(0, t.start), ...table, ...(entry && t.end < lines.length ? [""] : []), ...lines.slice(t.end)];
  } else if (entry) {
    while (lines.length && lines.at(-1).trim() === "") lines.pop();
    lines = [...lines, ...(lines.length ? [""] : []), ...table];
  }
  while (lines.length && lines.at(-1).trim() === "") lines.pop();
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file) && !existsSync(`${file}.wridge-backup`)) copyFileSync(file, `${file}.wridge-backup`);
  writeFileSync(`${file}.wridge-tmp`, lines.join(eol) + eol);
  renameSync(`${file}.wridge-tmp`, file);
}

/** The app's "wridge" entry now: { entry } (undefined when there is none) or { error, code }. */
function currentEntry(app) {
  if (app.format === "toml") {
    const r = readToml(app.file);
    return r.error ? r : { entry: r.entry };
  }
  const { data, error, code } = readConfig(app.file);
  if (error) return { error, code };
  const servers = data[app.key];
  const entry = servers && typeof servers === "object" ? servers.wridge : undefined;
  return { entry: entry && typeof entry === "object" ? entry : undefined };
}

/**
 * What an app has now: "off", "on" (this wridge), "app" (the wridge app, over http), "other" (wridge started
 * some other way, e.g. npx or another copy) or "unreadable". `detail` says what the entry runs.
 */
export function appState(app, cmd) {
  const { entry, error, code } = currentEntry(app);
  if (error) return { status: "unreadable", detail: error, reason: code };
  if (!entry) return { status: "off" };
  if (entry.url || entry.type === "http" || entry.type === "remote") return { status: "app", detail: String(entry.url ?? "") };
  return { status: sameCommand(entry, cmd) ? "on" : "other", detail: commandOf(entry).join(" ") };
}

/** What to paste by hand when a file can't be changed for you. */
export function snippetFor(app, cmd) {
  const entry = app.entry(cmd);
  if (app.format === "toml") return `[mcp_servers.wridge]\ncommand = ${JSON.stringify(entry.command)}\nargs = ${JSON.stringify(entry.args)}`;
  return JSON.stringify({ [app.key]: { wridge: entry } }, null, 2);
}

/** Adds (or repoints) the "wridge" entry; everything else in the file stays as it was. */
export function addToApp(app, cmd) {
  if (app.format === "toml") {
    const r = readToml(app.file);
    if (r.error) throw new Error(`${app.file}: ${r.error} — left it untouched`);
    return writeToml(app.file, r.text, app.entry(cmd));
  }
  const { data, error } = readConfig(app.file);
  if (error) throw new Error(`${app.file}: ${error} — left it untouched`);
  if (data[app.key] !== undefined && (typeof data[app.key] !== "object" || Array.isArray(data[app.key]) || data[app.key] === null)) {
    throw new Error(`${app.file}: "${app.key}" isn't an object — left it untouched`);
  }
  data[app.key] ??= {};
  data[app.key].wridge = app.entry(cmd);
  writeConfig(app.file, data);
}

/** Takes out only the "wridge" entry. Returns false when there was none. */
export function removeFromApp(app) {
  if (app.format === "toml") {
    const r = readToml(app.file);
    if (r.error) throw new Error(`${app.file}: ${r.error} — left it untouched`);
    if (!r.entry) return false;
    writeToml(app.file, r.text, null);
    return true;
  }
  const { data, error } = readConfig(app.file);
  if (error) throw new Error(`${app.file}: ${error} — left it untouched`);
  const servers = data[app.key];
  if (!servers || typeof servers !== "object" || !("wridge" in servers)) return false;
  delete servers.wridge;
  writeConfig(app.file, data);
  return true;
}

/** For any other MCP app: the values to type in, the common JSON, one command line, and a message for an AI. */
export function genericSetup(cmd) {
  const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  const json = JSON.stringify({ mcpServers: { wridge: { command: cmd.command, args: cmd.args } } }, null, 2);
  return {
    name: "wridge",
    command: cmd.command,
    args: cmd.args,
    line: [cmd.command, ...cmd.args].map(quote).join(" "),
    json,
    prompt: `Add an MCP server to your own settings for all my projects (user-wide, not this project):
name: wridge
type: stdio (a local command)
command: ${JSON.stringify(cmd.command)}
args: ${JSON.stringify(cmd.args)}
Keep every other setting as it is. Then tell me how to reload you so the wridge tools show up.`,
  };
}

// ---- a project (`wridge init`) ----
// The files go into git, so a teammate on Windows or macOS gets the same ones: they start `node` with the
// project's own copy (a devDependency), never `npx` (which needs `cmd /c` on Windows and breaks on macOS).
const BIN_IN_PROJECT = "node_modules/@warayut/wridge/bin.mjs";
export const PROJECT_APPS = [
  // Claude Code starts project servers in the project folder and asks once before using them; GitHub Copilot
  // CLI reads this file too (no "type": each reads a plain command entry as a local one)
  { id: "claude-code", name: "Claude Code", file: ".mcp.json", key: "mcpServers", entry: { command: "node", args: [BIN_IN_PROJECT] } },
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
