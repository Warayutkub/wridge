// `wridge setup` (the page's server and the config files it changes) and `wridge init` (a project).
// Every file lives in temp folders: WRIDGE_SETUP_HOME stands in for the home folder, WRIDGE_HOME for ~/.wridge.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { promisify } from "node:util";

const HOME = mkdtempSync(join(tmpdir(), "wridge-setup-home-"));
const WHOME = mkdtempSync(join(tmpdir(), "wridge-home-"));
process.env.WRIDGE_SETUP_HOME = HOME;
process.env.WRIDGE_HOME = WHOME;
const { aiApps, detectProjectApps, initProject, userCommand } = await import("../install.mjs");
const { startSetup } = await import("../setup.mjs");
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const BIN = join(ROOT, "packages", "frontend", "bin.mjs");
after(() => {
  for (const d of [HOME, WHOME]) rmSync(d, { recursive: true, force: true });
});

const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
function call(port, method, path, { body, secret, host = `127.0.0.1:${port}`, origin } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const headers = { host };
    if (secret) headers["x-wridge-setup"] = secret;
    if (origin) headers.origin = origin;
    if (data) Object.assign(headers, { "content-type": "application/json", "content-length": data.length });
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed = text;
        try { parsed = JSON.parse(text); } catch { /* a page */ }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on("error", reject);
    req.end(data);
  });
}

test("how apps start wridge: installed = this node + bin by full path; npx or a project = npx", () => {
  const installed = join(tmpdir(), "npm", "node_modules", "@warayut", "wridge", "bin.mjs");
  assert.deepEqual(userCommand({ bin: installed, execPath: "/usr/bin/node", cwd: HOME }), { command: "/usr/bin/node", args: [installed] });
  const npx = join(tmpdir(), "npm-cache", "_npx", "abc", "node_modules", "@warayut", "wridge", "bin.mjs");
  assert.deepEqual(userCommand({ bin: npx, platform: "win32" }), { command: "cmd", args: ["/c", "npx", "-y", "@warayut/wridge"] });
  assert.deepEqual(userCommand({ bin: npx, platform: "darwin", execPath: "/nowhere/node" }).args, ["-y", "@warayut/wridge"]);
  const inProject = join(HOME, "shop", "node_modules", "@warayut", "wridge", "bin.mjs");
  assert.deepEqual(userCommand({ bin: inProject, platform: "win32", cwd: join(HOME, "shop") }).command, "cmd");
});

test("the setup page: a secret, Host and Origin checks, and only the wridge entry changes", async () => {
  // what's already on this computer: Claude Code with the wridge app and other servers, Cursor with a comment
  writeFileSync(join(HOME, ".claude.json"), JSON.stringify({ numStartups: 7, projects: { a: 1 }, mcpServers: { other: { command: "x" }, wridge: { type: "http", url: "http://127.0.0.1:3156/mcp" } } }));
  mkdirSync(join(HOME, ".cursor"));
  writeFileSync(join(HOME, ".cursor", "mcp.json"), '{\n  // mine\n  "mcpServers": {}\n}\n');
  const cursorBefore = readFileSync(join(HOME, ".cursor", "mcp.json"), "utf8");
  let opened = null;
  const s = await startSetup({ root: ROOT, version: "1.12.0", bin: BIN, onOpenFolder: (d) => (opened = d) });
  after(() => s.close());
  assert.match(s.url, /^http:\/\/127\.0\.0\.1:\d+\/\?t=[\w-]{20,}$/);
  const { port, secret } = s;

  // the page itself and its styles load without the secret; the API needs it
  const page = await call(port, "GET", "/");
  assert.equal(page.status, 200);
  assert.match(page.body, /X-Wridge-Setup/);
  assert.equal((await call(port, "GET", "/fonts/ibm-plex-mono-latin-400-normal.woff2")).status, 200);
  // everything the page loads is served: styles, the kit, the mascot stickers, and the "done" animation + its player
  const loads = [...page.body.matchAll(/(?:src|href)="(\/[^"#?]+)"/g)].map((m) => m[1]);
  assert.ok(loads.includes("/stickers/music.png") && loads.includes("/stickers/cheer.png"), loads.join(" "));
  for (const path of [...loads, "/lottie/success.json", "/vendor/lottie.min.js"]) assert.equal((await call(port, "GET", path)).status, 200, path);
  assert.equal((await call(port, "GET", "/stickers/nope.png")).status, 404);
  assert.equal((await call(port, "GET", "/api/state")).status, 403);
  assert.equal((await call(port, "GET", "/api/state", { secret: "x".repeat(secret.length) })).status, 403);
  assert.equal((await call(port, "GET", "/api/state", { secret, host: `evil.example:${port}` })).status, 403, "DNS rebinding");
  assert.equal((await call(port, "POST", "/api/app", { secret, origin: "https://evil.example", body: { id: "cursor", action: "add" } })).status, 403, "another web page");

  let st = (await call(port, "GET", "/api/state", { secret })).body;
  assert.equal(st.version, "1.12.0");
  const by = (id) => st.apps.find((a) => a.id === id);
  assert.equal(by("claude-code").status, "app");
  assert.equal(by("claude-code").found, true);
  assert.equal(by("cursor").status, "unreadable");
  assert.equal(by("vscode").found, false);
  assert.match(by("cursor").snippet, /"mcpServers"/);

  // Claude Code: the app's entry is replaced (asked on the page), the rest of the file stays, a backup is kept
  st = (await call(port, "POST", "/api/app", { secret, body: { id: "claude-code", action: "add" } })).body;
  assert.equal(by("claude-code").status, "on");
  const claude = readJson(join(HOME, ".claude.json"));
  assert.deepEqual(claude.mcpServers.wridge, { type: "stdio", command: process.execPath, args: [BIN] });
  assert.deepEqual(claude.mcpServers.other, { command: "x" });
  assert.equal(claude.numStartups, 7);
  assert.equal(readJson(join(HOME, ".claude.json.wridge-backup")).mcpServers.wridge.type, "http");
  assert.ok(!existsSync(join(HOME, ".claude.json.wridge-tmp")));

  // Cursor's file has a comment: not touched, and the page says why
  const refused = await call(port, "POST", "/api/app", { secret, body: { id: "cursor", action: "add" } });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /plain JSON/);
  assert.equal(readFileSync(join(HOME, ".cursor", "mcp.json"), "utf8"), cursorBefore);

  // VS Code isn't installed yet: the file and its folders are made, with VS Code's own key
  st = (await call(port, "POST", "/api/app", { secret, body: { id: "vscode", action: "add" } })).body;
  const vscode = aiApps().find((a) => a.id === "vscode").file;
  assert.deepEqual(Object.keys(readJson(vscode)), ["servers"]);
  assert.equal(readJson(vscode).servers.wridge.type, "stdio");

  // remove takes out only wridge
  st = (await call(port, "POST", "/api/app", { secret, body: { id: "claude-code", action: "remove" } })).body;
  assert.equal(by("claude-code").status, "off");
  assert.deepEqual(readJson(join(HOME, ".claude.json")).mcpServers, { other: { command: "x" } });
  assert.equal((await call(port, "POST", "/api/app", { secret, body: { id: "nope", action: "add" } })).status, 400);

  await call(port, "POST", "/api/plugin/open", { secret });
  assert.equal(opened, join(WHOME, "figma-plugin"));

  assert.equal((await call(port, "POST", "/api/done", { secret })).status, 200);
  assert.equal(await s.done, "done");
  await assert.rejects(call(port, "GET", "/"), "the server is gone");
});

test("the setup page closes itself when nobody uses it", async () => {
  const s = await startSetup({ root: ROOT, version: "1.12.0", bin: BIN, idleMs: 150 });
  assert.equal(await s.done, "idle");
});

test("init: the project's files, for Windows and macOS alike, keeping what was there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wridge-project-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(initProject({ dir, apps: ["claude-code"], version: "1.12.0", install: false }), /no package\.json/);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "shop", private: true }));
  assert.deepEqual(detectProjectApps(dir), ["claude-code"]);
  mkdirSync(join(dir, ".vscode"));
  writeFileSync(join(dir, ".vscode", "mcp.json"), JSON.stringify({ servers: { db: { command: "db" } }, inputs: [] }));
  assert.deepEqual(detectProjectApps(dir), ["vscode"]);

  const written = await initProject({ dir, apps: ["claude-code", "cursor", "vscode"], version: "1.12.0", install: false });
  assert.deepEqual(written.map((w) => w.file), [".mcp.json", ".cursor/mcp.json", ".vscode/mcp.json"]);
  assert.deepEqual(readJson(join(dir, ".mcp.json")), { mcpServers: { wridge: { command: "node", args: ["node_modules/@warayut/wridge/bin.mjs"] } } });
  assert.deepEqual(readJson(join(dir, ".cursor", "mcp.json")).mcpServers.wridge.args, ["${workspaceFolder}/node_modules/@warayut/wridge/bin.mjs"]);
  const vs = readJson(join(dir, ".vscode", "mcp.json"));
  assert.deepEqual(vs.servers.db, { command: "db" });
  assert.deepEqual(vs.inputs, []);
  assert.equal(vs.servers.wridge.cwd, "${workspaceFolder}");
  assert.ok(!existsSync(join(dir, ".mcp.json.wridge-backup")), "git keeps the old file; no backups in the project");
});

test("init from the command line (no npm install), and a person running plain `wridge` gets help", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wridge-project-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "package.json"), "{}");
  const run = promisify(execFile);
  const env = { ...process.env, WRIDGE_HOME: WHOME };
  const { stdout } = await run(process.execPath, [BIN, "init", "--cursor", "--no-install"], { cwd: dir, env });
  assert.match(stdout, /Cursor\s+\.cursor\/mcp\.json/);
  assert.match(stdout, /Commit package\.json, package-lock\.json and \.cursor\/mcp\.json/);
  assert.ok(existsSync(join(dir, ".cursor", "mcp.json")));
  assert.ok(!existsSync(join(dir, ".mcp.json")));
  assert.ok(existsSync(join(WHOME, "figma-plugin", "manifest.json")));
  const none = await run(process.execPath, [BIN, "init", "--no-install"], { cwd: WHOME, env }).catch((e) => e);
  assert.equal(none.code, 1);
  assert.match(none.stderr, /no package\.json/);
  assert.match((await run(process.execPath, [BIN, "--help"], { env })).stdout, /wridge setup/);
});

test("TOML configs (Codex): only the [mcp_servers.wridge] table is added, changed or removed", async () => {
  const { addToApp, appState, removeFromApp, snippetFor } = await import("../install.mjs");
  const file = join(HOME, "codex", "config.toml");
  const app = { id: "t", name: "T", file, format: "toml", entry: (c) => ({ command: c.command, args: c.args }) };
  const cmd = { command: "C:\\Program Files\\nodejs\\node.exe", args: ["C:\\npm\\bin.mjs"] };
  assert.equal(appState(app, cmd).status, "off");
  addToApp(app, cmd); // no file yet
  assert.equal(readFileSync(file, "utf8"), '[mcp_servers.wridge]\ncommand = "C:\\\\Program Files\\\\nodejs\\\\node.exe"\nargs = ["C:\\\\npm\\\\bin.mjs"]\n');
  assert.equal(appState(app, cmd).status, "on");

  const before = 'model = "o5"\r\n# my servers\r\n[mcp_servers.db]\r\ncommand = "db"\r\n\r\n[mcp_servers.wridge]\r\ncommand = "npx"\r\nargs = ["-y", "@warayut/wridge"]\r\n[mcp_servers.wridge.env]\r\nA = "1"\r\n\r\n[profiles.fast]\r\nmodel = "mini"\r\n';
  writeFileSync(file, before);
  assert.deepEqual(appState(app, cmd), { status: "other", detail: "npx -y @warayut/wridge" });
  addToApp(app, cmd);
  const after = readFileSync(file, "utf8");
  assert.ok(after.includes('[mcp_servers.db]\r\ncommand = "db"\r\n'), "other tables stay, with the file's line ends");
  assert.ok(after.includes('[mcp_servers.wridge]\r\ncommand = "C:\\\\Program Files\\\\nodejs\\\\node.exe"\r\nargs = ["C:\\\\npm\\\\bin.mjs"]\r\n\r\n[profiles.fast]'));
  assert.ok(!after.includes("[mcp_servers.wridge.env]") && !after.includes("npx"), "the old wridge table is replaced whole");
  assert.equal(appState(app, cmd).status, "on");
  assert.equal(readFileSync(`${file}.wridge-backup`, "utf8"), before);

  assert.equal(removeFromApp(app), true);
  assert.equal(readFileSync(file, "utf8"), 'model = "o5"\r\n# my servers\r\n[mcp_servers.db]\r\ncommand = "db"\r\n\r\n[profiles.fast]\r\nmodel = "mini"\r\n');
  assert.equal(removeFromApp(app), false);

  // wridge written as an inline table: left alone, the page shows what to paste
  writeFileSync(file, '[mcp_servers]\nwridge = { command = "x" }\n');
  assert.equal(appState(app, cmd).status, "unreadable");
  assert.throws(() => addToApp(app, cmd), /left it untouched/);
  assert.match(snippetFor(app, cmd), /^\[mcp_servers\.wridge\]\ncommand = /);
});

test("any other MCP app: the values, the common JSON, one command line and a message for an AI", async () => {
  const { genericSetup } = await import("../install.mjs");
  const g = genericSetup({ command: "C:\\Program Files\\nodejs\\node.exe", args: ["C:\\npm\\bin.mjs"] });
  assert.equal(g.name, "wridge");
  assert.equal(g.line, '"C:\\Program Files\\nodejs\\node.exe" C:\\npm\\bin.mjs');
  assert.deepEqual(JSON.parse(g.json), { mcpServers: { wridge: { command: "C:\\Program Files\\nodejs\\node.exe", args: ["C:\\npm\\bin.mjs"] } } });
  assert.match(g.prompt, /name: wridge/);
  assert.match(g.prompt, /user-wide/);
});

test("every app in the list: its own file under the home folder, its own entry, found by its own folders", async () => {
  const { addToApp, aiApps, appState } = await import("../install.mjs");
  const home = mkdtempSync(join(tmpdir(), "wridge-apps-home-"));
  const saved = process.env.WRIDGE_SETUP_HOME;
  process.env.WRIDGE_SETUP_HOME = home;
  after(() => rmSync(home, { recursive: true, force: true }));
  try {
    const cmd = { command: "/usr/bin/node", args: ["/npm/bin.mjs"] };
    mkdirSync(join(home, ".gemini", "config"), { recursive: true }); // Antigravity, not Gemini CLI
    mkdirSync(join(home, ".codeium", "windsurf"), { recursive: true }); // an older Windsurf
    const apps = Object.fromEntries(aiApps({ platform: "win32" }).map((a) => [a.id, a]));
    assert.deepEqual(Object.keys(apps), ["claude-code", "claude-desktop", "cursor", "vscode", "codex", "antigravity", "gemini-cli", "copilot-cli", "windsurf", "kiro", "lm-studio"]);
    assert.equal(aiApps({ platform: "linux" }).some((a) => a.id === "claude-desktop"), false);
    assert.equal(apps.antigravity.found, true);
    assert.equal(apps["gemini-cli"].found, false);
    assert.equal(apps.windsurf.file, join(home, ".codeium", "windsurf", "mcp_config.json"));
    const want = {
      codex: [join(home, ".codex", "config.toml")],
      antigravity: [join(home, ".gemini", "config", "mcp_config.json"), "mcpServers", { command: cmd.command, args: cmd.args }],
      "gemini-cli": [join(home, ".gemini", "settings.json"), "mcpServers", { command: cmd.command, args: cmd.args }],
      "copilot-cli": [join(home, ".copilot", "mcp-config.json"), "mcpServers", { type: "local", command: cmd.command, args: cmd.args, tools: ["*"] }],
      windsurf: [join(home, ".codeium", "windsurf", "mcp_config.json"), "mcpServers", { command: cmd.command, args: cmd.args }],
      kiro: [join(home, ".kiro", "settings", "mcp.json"), "mcpServers", { command: cmd.command, args: cmd.args }],
      "lm-studio": [join(home, ".lmstudio", "mcp.json"), "mcpServers", { command: cmd.command, args: cmd.args }],
    };
    for (const [id, [file, key, entry]] of Object.entries(want)) {
      assert.equal(apps[id].file, file, id);
      addToApp(apps[id], cmd);
      if (key) assert.deepEqual(readJson(file)[key].wridge, entry, id);
      assert.equal(appState(apps[id], cmd).status, "on", id);
    }
    assert.match(readFileSync(want.codex[0], "utf8"), /^\[mcp_servers\.wridge\]\ncommand = "\/usr\/bin\/node"\nargs = \["\/npm\/bin\.mjs"\]\n$/);
    // once Devin Desktop's own folder exists, Windsurf's row uses it
    mkdirSync(join(home, "AppData", "Roaming", "devin"), { recursive: true });
    assert.equal(aiApps({ platform: "win32" }).find((a) => a.id === "windsurf").file, join(home, "AppData", "Roaming", "devin", "mcp_config.json"));
    assert.equal(aiApps({ platform: "darwin" }).find((a) => a.id === "windsurf").file, join(home, ".codeium", "windsurf", "mcp_config.json"), "macOS: no ~/.config/devin yet");
    mkdirSync(join(home, ".config", "devin"), { recursive: true });
    assert.equal(aiApps({ platform: "darwin" }).find((a) => a.id === "windsurf").file, join(home, ".config", "devin", "mcp_config.json"));
  } finally {
    process.env.WRIDGE_SETUP_HOME = saved;
  }
});
