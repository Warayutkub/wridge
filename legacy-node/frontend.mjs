// wridge on npm (the "frontend" edition): the Figma tools, 18 design/frontend skills and a small dashboard, for any OS.
// Each AI app (Claude Code, Cursor…) starts its own copy over stdio. Only one process can hold the plugin
// port, so the first one up is the hub (plugin socket 3155 + dashboard/API 3156) and the others send their
// tool calls to it (POST /api/tool, X-Wridge-Session). When the wridge app is running, the app is the hub.
// If the hub goes away, the next call makes this process the hub; the plugin reconnects by itself.
//
// Run by packages/frontend/bin.mjs: main(argv, { root }) — root holds skills/, AI_GUIDE.md, web/, figma-plugin/.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createBridge } from "./bridge.mjs";
import { FRONTEND_SKILLS } from "./editions.mjs";
import { copyPlugin, detectProjectApps, ensurePlugin, initProject, installKind, PROJECT_APPS, pluginDir, runNpm } from "./install.mjs";
import { startSetup } from "./setup.mjs";
import { editionText } from "./skills.mjs";

const WS_PORT = Number(process.env.WARA_PORT ?? 3155);
const HTTP_PORT = Number(process.env.WARA_HTTP_PORT ?? 3156);
const HOST = `127.0.0.1:${HTTP_PORT}`;
const DASHBOARD = `http://localhost:${HTTP_PORT}`;
// Tools that answer from this package itself, also when another process is the hub.
const LOCAL_TOOLS = new Set(["get_skill", "describe_tool"]);

const log = (...args) => console.error(`[wridge ${new Date().toLocaleTimeString("en-GB")}]`, ...args);
const textResult = (text, isError = false) => ({ content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) });

const HELP = `wridge (npm) — Figma for AI (design + frontend skills)

Start (pick one)
  For you, on this computer:   npm install -g @warayut/wridge
                               wridge setup     a page with a button per AI app + where the Figma plugin is
  For a project (team, git):   npx @warayut/wridge init     in the project folder; commit the files it writes

Commands (installed: wridge <command>; otherwise npx @warayut/wridge <command>)
  setup          add wridge to Claude Code, Cursor, VS Code or Claude Desktop for this computer
  init           add wridge to this project: a devDependency + .mcp.json / .cursor / .vscode files
                 (--claude --cursor --vscode pick the apps; --no-install skips npm install)
  plugin         copy the Figma plugin to ~/.wridge/figma-plugin and show how to add it
  open           open the dashboard (${DASHBOARD})
  status         is wridge running, is Figma connected
  update         get the newest wridge (installed with npm install -g)
  mcp            the MCP server over stdio (what AI apps run; also what runs with no command)
  --version

Options: --profile=core|design|all (tools listed to the AI; the rest stay callable), WARA_PORT / WARA_HTTP_PORT (ports)`;

// ---- talking to a hub ----

/** One request to the dashboard/API port. Resolves { status, body } (body parsed when JSON). */
export function hubRequest(method, path, { body, session, timeoutMs = 0, port = HTTP_PORT } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = { host: `127.0.0.1:${port}`, accept: "application/json" };
    if (data) Object.assign(headers, { "content-type": "application/json", "content-length": data.length });
    if (session) headers["x-wridge-session"] = session;
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed = text;
        try { parsed = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, body: parsed });
      });
      res.on("error", reject);
    });
    if (timeoutMs) req.setTimeout(timeoutMs, () => req.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

/** The status of the wridge on the API port, or null when nothing (or something else) answers there. */
export async function probe(port = HTTP_PORT) {
  try {
    const { status, body } = await hubRequest("GET", "/api/status", { timeoutMs: 1500, port });
    return status === 200 && body && typeof body.version === "string" && body.ports ? body : null;
  } catch {
    return null;
  }
}

function listenOnce(server, port) {
  return new Promise((resolve, reject) => {
    const ok = () => { server.off("error", fail); resolve(); };
    const fail = (err) => { server.off("listening", ok); reject(err); };
    server.once("listening", ok);
    server.once("error", fail);
    server.listen(port, "127.0.0.1");
  });
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => {}).unref();
  } catch { /* no browser here */ }
}

// ---- the server ----

/**
 * Everything one process runs: the bridge (tools, plugin socket), the dashboard, and hub/forward logic.
 * Nothing listens until connect().
 */
export function createFrontend({ root, version, profile = "core", session = `frontend-${randomUUID().slice(0, 8)}` }) {
  const web = join(root, "web");
  const bridge = createBridge({
    httpPort: HTTP_PORT,
    version,
    edition: "frontend",
    guidePath: join(root, "AI_GUIDE.md"),
    skillsDir: join(root, "skills"),
    skillNames: FRONTEND_SKILLS,
    log,
    onShowApp: () => openBrowser(DASHBOARD), // the plugin's "Open wridge": this edition has the dashboard
  });
  const { state } = bridge;
  // AI sessions that sent a tool call lately (this process's own one included), for the dashboard.
  const sessions = new Map([[session, Date.now()]]);
  const activeSessions = () => [...sessions.values()].filter((t) => Date.now() - t < 15 * 60_000).length;

  const PAGES = {
    "/": ["dashboard.html", "text/html"],
    "/skills": ["skills.html", "text/html"],
    "/ui.css": ["ui.css", "text/css"],
    "/fonts.css": ["fonts.css", "text/css"],
    "/ui.js": ["ui.js", "text/javascript"],
    "/app-icons.js": ["app-icons.js", "text/javascript"],
  };
  const ASSETS = [
    [/^\/lottie\/([a-z0-9-]+)\.json$/, "lottie", "json", "application/json; charset=utf-8", "no-cache"],
    [/^\/fonts\/([a-z0-9-]+)\.woff2$/, "fonts", "woff2", "font/woff2", "max-age=31536000"],
    [/^\/stickers\/([a-z0-9-]+)\.png$/, "stickers", "png", "image/png", "max-age=86400"],
  ];
  // The Lottie player ui.js loads: packed, a copy in web/vendor (build.mjs); in the repo, legacy-node's package.
  const VENDOR = { "/vendor/lottie.min.js": "lottie-web/build/player/lottie.min.js" };
  const vendorFile = (spec) => {
    const packed = join(web, "vendor", basename(spec));
    return existsSync(packed) ? packed : createRequire(import.meta.url).resolve(spec);
  };
  const ALLOWED_HOSTS = new Set([`localhost:${HTTP_PORT}`, `127.0.0.1:${HTTP_PORT}`]);
  const ALLOWED_ORIGINS = new Set([...ALLOWED_HOSTS].map((h) => `http://${h}`));

  // A page of this edition: the app's own page without its <!-- app --> parts, marked for ui.js.
  const page = (file) => editionText(readFileSync(join(web, file), "utf8"), "frontend").replace("<html", '<html data-edition="frontend"');

  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  async function readJson(req, limit = 1_000_000) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new Error("Request body too large");
      chunks.push(chunk);
    }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  }

  function status() {
    bridge.refreshFileName();
    return {
      version,
      edition: "frontend",
      fileName: state.fileName,
      openFiles: bridge.openFiles(),
      today: state.today,
      coreToolCount: bridge.profileTools(profile).length,
      skillCount: bridge.skills().length,
      pid: process.pid,
      startedAt: state.startedAt,
      paused: state.paused,
      pluginConnected: bridge.pluginConnected(),
      pairing: bridge.pairingInfo(),
      ports: { plugin: WS_PORT, http: HTTP_PORT },
      toolCount: bridge.TOOLS.length,
      sessions: activeSessions(),
      history: state.history,
    };
  }

  const http = createServer(async (req, res) => {
    // Host check blocks DNS rebinding; Origin check blocks other websites (AI apps send no Origin).
    if (!ALLOWED_HOSTS.has(req.headers.host ?? "")) return json(res, 403, { error: "forbidden host" });
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "forbidden origin" });
    const { pathname } = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (req.method === "GET" && PAGES[pathname]) {
        const [file, type] = PAGES[pathname];
        res.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
        return res.end(type === "text/html" ? page(file) : readFileSync(join(web, file), "utf8"));
      }
      if (req.method === "GET" && VENDOR[pathname]) {
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "max-age=86400" });
        return res.end(readFileSync(vendorFile(VENDOR[pathname])));
      }
      for (const [re, dir, ext, type, cache] of ASSETS) {
        const name = req.method === "GET" && re.exec(pathname)?.[1];
        if (!name) continue;
        const file = join(web, dir, `${name}.${ext}`);
        if (!existsSync(file)) return json(res, 404, { error: "not found" });
        res.writeHead(200, { "Content-Type": type, "Cache-Control": cache });
        return res.end(readFileSync(file));
      }
      switch (`${req.method} ${pathname}`) {
        case "GET /guide":
          res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
          return res.end(bridge.readGuide());
        case "GET /api/skills":
          return json(res, 200, bridge.skills().map(({ name, description, area, file, tokens, body }) => ({
            name, description, area: area === "design" || area === "code" ? area : "both", file: `skills/${file}`, tokens, body,
          })));
        case "GET /api/status":
          if (state.today.day !== new Date().toDateString()) state.today = { day: new Date().toDateString(), count: 0, errors: 0, totalMs: 0 };
          return json(res, 200, status());
        case "GET /api/tools":
          return json(res, 200, bridge.TOOLS.map((t) => ({ name: t.name, description: t.description, params: bridge.toolSchema(t) })));
        case "POST /api/tool": {
          const { name, args } = await readJson(req, 50_000_000);
          sessions.set(String(req.headers["x-wridge-session"] ?? "shared").slice(0, 128), Date.now());
          const t = bridge.findTool(name);
          if (!t) return json(res, 404, { isError: true, content: [{ type: "text", text: `Unknown tool "${name}"` }] });
          const parsed = z.object(t.inputSchema).safeParse(args ?? {});
          if (!parsed.success) return json(res, 400, { isError: true, content: [{ type: "text", text: z.prettifyError(parsed.error) }] });
          return json(res, 200, await bridge.runTool(t, parsed.data, "MCP"));
        }
        case "POST /api/pause": {
          state.paused = Boolean((await readJson(req)).paused);
          log(state.paused ? "Paused AI commands" : "Resumed AI commands");
          bridge.notifyPlugin();
          return json(res, 200, { paused: state.paused });
        }
        default:
          if (req.method === "GET" && !pathname.startsWith("/api/") && (req.headers.accept ?? "").includes("text/html")) {
            res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(page("404.html"));
          }
          return json(res, 404, { error: "not found" });
      }
    } catch (err) {
      log(`${req.method} ${pathname} failed: ${err.message}`);
      if (!res.headersSent) json(res, 500, { error: err.message });
    }
  });

  // ---- hub or forward ----
  let mode = "none"; // "hub": this process holds the ports; "forward": another wridge does
  let connecting = null;

  // A follower of another AI app's wridge (npm) takes the ports as soon as that app closes, so the plugin
  // and the dashboard come back without waiting for this AI's next tool call. Only a refused connection
  // counts (a busy hub just answers late), and it never takes the ports of the wridge app, which the
  // person may be restarting: then the next tool call takes over, as before.
  let watch = null;
  function watchHub(edition) {
    clearInterval(watch);
    watch = null;
    if (edition !== "frontend") return;
    watch = setInterval(async () => {
      if (mode !== "forward" || connecting) return;
      try {
        await hubRequest("GET", "/api/status", { timeoutMs: 1500 });
      } catch (err) {
        if (err.code === "ECONNREFUSED" && mode === "forward" && !connecting) await connect();
      }
    }, 2000);
    watch.unref();
  }

  async function tryHub() {
    try {
      await listenOnce(bridge.wsHttp, WS_PORT);
    } catch {
      return false;
    }
    try {
      await listenOnce(http, HTTP_PORT);
    } catch {
      bridge.wsHttp.close();
      return false;
    }
    log(`hub: plugin ws://localhost:${WS_PORT} · dashboard ${DASHBOARD}`);
    return true;
  }

  /** Picks the mode: follow a wridge that is up, else become the hub. */
  function connect() {
    connecting ??= (async () => {
      for (let attempt = 0; attempt < 10; attempt++) {
        const other = await probe();
        if (other) {
          if (mode !== "forward") log(`using the wridge ${other.edition === "frontend" ? "hub" : "app"} at ${DASHBOARD} (v${other.version})`);
          watchHub(other.edition);
          return (mode = "forward");
        }
        if (await tryHub()) {
          watchHub(null);
          return (mode = "hub");
        }
        // another process is binding the ports right now: wait for it to answer
        await new Promise((r) => setTimeout(r, 200));
      }
      log(`ports ${WS_PORT}/${HTTP_PORT} are taken by another program`);
      return (mode = "none");
    })().finally(() => (connecting = null));
    return connecting;
  }

  async function forward(t, args) {
    try {
      const { status: code, body } = await hubRequest("POST", "/api/tool", { body: { name: t.name, args }, session });
      if (body && Array.isArray(body.content)) return body;
      return textResult(`wridge at ${DASHBOARD} answered ${code}: ${typeof body === "string" ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300)}`, true);
    } catch (err) {
      if (err.code === "ECONNREFUSED") {
        // The hub is gone and never got this call: take over (or follow the new hub) and run it.
        await connect();
        if (mode === "hub") return bridge.runTool(t, args, "MCP");
        if (mode === "forward") return forwardOnce(t, args);
      }
      // ECONNRESET and the like: the call may have reached Figma, so it is not repeated.
      mode = "none";
      return textResult(`The wridge hub at ${DASHBOARD} stopped during "${t.name}" (${err.code ?? err.message}). Check the Figma file, then try again.`, true);
    }
  }
  async function forwardOnce(t, args) {
    try {
      const { body } = await hubRequest("POST", "/api/tool", { body: { name: t.name, args }, session });
      return body && Array.isArray(body.content) ? body : textResult(`wridge at ${DASHBOARD} answered: ${JSON.stringify(body).slice(0, 300)}`, true);
    } catch (err) {
      return textResult(`wridge at ${DASHBOARD} is not answering (${err.code ?? err.message}).`, true);
    }
  }

  /** Runs one tool for this process's AI: here (hub, or a local tool) or at the hub. */
  async function run(t, args) {
    if (LOCAL_TOOLS.has(t.name)) return bridge.runTool(t, args, "MCP");
    if (mode === "none") await connect();
    if (mode === "hub") {
      sessions.set(session, Date.now());
      return bridge.runTool(t, args, "MCP");
    }
    if (mode === "forward") return forward(t, args);
    return textResult(`wridge can't start: ports ${WS_PORT} and ${HTTP_PORT} are used by another program. Free them, or set WARA_PORT / WARA_HTTP_PORT (the Figma plugin uses ${WS_PORT}).`, true);
  }

  function close() {
    watchHub(null);
    if (mode === "hub") {
      bridge.closePlugins("wridge stopped");
      http.close();
    }
    mode = "none";
  }

  return { bridge, http, connect, run, close, status, mode: () => mode, session };
}

// ---- commands ----

async function serveStdio({ root, version, profile }) {
  // stdout is the MCP channel: anything else printed there would break it.
  console.log = (...args) => console.error(...args);
  // the plugin copy Figma imports: brought up to this version, so updating wridge updates the plugin too
  try {
    if (ensurePlugin(root, version) === "copied") log(`Figma plugin ${version} is in ${pluginDir()} (reopen it in Figma to use it)`);
  } catch (err) {
    log(`couldn't update the Figma plugin in ${pluginDir()}: ${err.message}`);
  }
  const fe = createFrontend({ root, version, profile });
  await fe.connect();
  const server = fe.bridge.createMcpServer(profile, { run: (t, args) => fe.run(t, args) });
  const transport = new StdioServerTransport();
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    fe.close();
    setTimeout(() => process.exit(0), 200);
  };
  transport.onclose = shutdown;
  process.stdin.on("end", shutdown);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  await server.connect(transport);
}

/** Asks one question in the terminal. */
async function ask(question) {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

const APP_FLAGS = { claude: "claude-code", cursor: "cursor", vscode: "vscode" };

async function init(argv, { root, version }) {
  const dir = process.cwd();
  let apps = Object.entries(APP_FLAGS).filter(([f]) => argv.includes(`--${f}`)).map(([, id]) => id);
  if (!apps.length) {
    apps = detectProjectApps(dir);
    if (process.stdin.isTTY && !argv.includes("--yes")) {
      const names = (ids) => ids.map((id) => PROJECT_APPS.find((a) => a.id === id).name).join(", ");
      const answer = (await ask(`Add wridge to this project for which AI apps? [${names(apps)}]\n(Enter to accept, or type any of: claude cursor vscode) `)).trim().toLowerCase();
      if (answer) {
        const picked = answer.split(/[\s,]+/).map((w) => APP_FLAGS[w] ?? (w === "code" ? "vscode" : null));
        if (picked.includes(null) || !picked.length) throw new Error(`Didn't understand "${answer}". Use: claude, cursor, vscode.`);
        apps = [...new Set(picked)];
      }
    }
  }
  const written = await initProject({ dir, apps, version, install: !argv.includes("--no-install") });
  let plugin = "";
  try {
    ensurePlugin(root, version);
    plugin = join(pluginDir(), "manifest.json");
  } catch (err) {
    plugin = `couldn't copy it (${err.message}); run: npx @warayut/wridge plugin`;
  }
  const ok = written.filter((w) => !w.error);
  console.log(`\nwridge ${version} is in this project.`);
  for (const w of ok) console.log(`  ${w.name.padEnd(12)} ${w.file}`);
  for (const w of written.filter((x) => x.error)) console.log(`  ${w.name.padEnd(12)} ${w.file}: ${w.error}`);
  console.log(`
Next
  1. Commit package.json, package-lock.json${ok.length ? ` and ${ok.map((w) => w.file).join(", ")}` : ""}.
     Teammates run npm install; their AI app finds wridge when it opens this folder${ok.some((w) => w.id === "claude-code") ? "\n     (Claude Code asks once whether to use the project's servers: say yes)" : ""}.
     Any other AI app: in its project MCP settings add a server named wridge, command node,
     args node_modules/@warayut/wridge/bin.mjs (GitHub Copilot CLI already reads .mcp.json).
  2. Open a new session in your AI app here.
  3. Figma plugin, once per computer: in the Figma app, Plugins → Development → Import plugin from manifest…
     ${plugin}
     Then run Plugins → Development → wridge and type the 6-digit code your AI gives you.`);
}

export async function main(argv, { root, version, bin = process.argv[1] }) {
  const flag = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  const command = argv.find((a) => !a.startsWith("-")) ?? "mcp";
  const profile = flag("profile") ?? process.env.WRIDGE_PROFILE ?? "core";

  if (argv.includes("--version") || argv.includes("-v")) return console.log(version);
  if (argv.includes("--help") || argv.includes("-h") || command === "help") return console.log(HELP);

  // a person typing just `wridge` gets help, not an MCP server waiting silently for an AI app
  if (command === "mcp" && !argv.includes("mcp") && process.stdin.isTTY && process.stdout.isTTY) return console.log(HELP);

  switch (command) {
    case "mcp":
      return serveStdio({ root, version, profile });
    case "setup": {
      try {
        ensurePlugin(root, version);
      } catch (err) {
        console.error(`couldn't copy the Figma plugin: ${err.message}`);
      }
      const s = await startSetup({ root, version, bin, openPage: argv.includes("--no-open") ? null : openBrowser });
      console.log(`wridge setup is open in your browser:\n  ${s.url}\n(if it didn't open, paste that address into your browser; Ctrl+C here closes it)`);
      const why = await s.done;
      console.log(why === "idle" ? "Closed after 30 minutes without use. Run wridge setup to open it again." : "Done. Open a new session in your AI app.");
      return;
    }
    case "update": {
      const kind = installKind(bin);
      let packed = false;
      try {
        packed = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name === "@warayut/wridge";
      } catch { /* the repo */ }
      if (kind === "npx") return console.log("npx already runs the newest wridge each time (npx -y @warayut/wridge@latest to be sure). Restart your AI app.");
      if (kind === "project") return console.log("This project pins wridge: npm install --save-dev --save-exact @warayut/wridge@latest, then commit package.json and package-lock.json.");
      if (!packed) return console.log("This is wridge from its source folder; update it with git.");
      const code = await runNpm(["install", "-g", "@warayut/wridge@latest"], process.cwd());
      if (code !== 0) {
        process.exitCode = code;
        return console.error("npm couldn't update wridge (see above).");
      }
      return console.log("Updated. Restart your AI apps; the Figma plugin updates itself the next time wridge starts (reopen it in Figma).");
    }
    case "init":
      try {
        return await init(argv, { root, version });
      } catch (err) {
        console.error(err.message);
        process.exitCode = 1;
        return;
      }
    case "plugin": {
      const manifest = copyPlugin(root, version);
      console.log(`The wridge Figma plugin is in ${pluginDir()}

Add it once, in the Figma desktop app (Windows or Mac):
  1. Open any design file.
  2. Menu → Plugins → Development → Import plugin from manifest…
  3. Choose ${manifest}
Then run it from Plugins → Development → wridge, and keep its window open while your AI works.

Figma in a web browser can't import plugins; use the desktop app.`);
      return;
    }
    case "open": {
      const s = await probe();
      if (!s) return console.log(`wridge isn't running. It starts with your AI app once wridge is added to it: run wridge setup (or npx @warayut/wridge setup).`);
      openBrowser(DASHBOARD);
      return console.log(DASHBOARD);
    }
    case "status": {
      const s = await probe();
      if (!s) return console.log(`wridge isn't running on ${DASHBOARD}.`);
      console.log(`wridge ${s.edition === "frontend" ? "frontend" : "app"} v${s.version} · ${DASHBOARD}`);
      console.log(`Figma plugin: ${s.pluginConnected ? `connected${s.fileName ? ` — ${s.fileName}` : ""}` : "not connected (Plugins → Development → wridge)"}`);
      if (s.paused) console.log("Paused: AI commands wait until you resume on the dashboard.");
      return;
    }
    default:
      console.log(`Unknown command "${command}".\n\n${HELP}`);
      process.exitCode = 1;
  }
}
