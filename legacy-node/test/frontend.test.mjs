// wridge (npm) end to end: two AI apps start the package over stdio (packages/frontend/bin.mjs, run from
// the repo), the first becomes the hub, the second sends its calls there; when the first closes, the second
// takes over. Spare ports (never the user's 3155/3156) and a fake plugin window.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startFakePlugin, testPairingFile } from "../../server/app/parity/fake-plugin.mjs";
import { FRONTEND_SKILLS } from "../editions.mjs";

const BIN = fileURLToPath(new URL("../../packages/frontend/bin.mjs", import.meta.url));
const WS = 4755;
const HTTP = 4756;
const PAIRING = testPairingFile(); // the servers below know the fake plugin's token
const HOME = mkdtempSync(join(tmpdir(), "wridge-home-")); // never the real ~/.wridge
const VERSION = JSON.parse(readFileSync(new URL("../../src-tauri/tauri.conf.json", import.meta.url), "utf8")).version;
const open = [];
after(async () => {
  for (const c of open) await c.close().catch(() => {});
  rmSync(HOME, { recursive: true, force: true });
});

async function startAI(name, { ws = WS, http = HTTP } = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    env: { ...process.env, WARA_PORT: String(ws), WARA_HTTP_PORT: String(http), WRIDGE_PAIRING_FILE: PAIRING, WRIDGE_HOME: HOME },
    stderr: "pipe",
  });
  const client = new Client({ name, version: "1.0.0" });
  await client.connect(transport);
  open.push(client);
  return { client, pid: transport.pid };
}

function get(path) {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: HTTP, path, headers: { host: `127.0.0.1:${HTTP}`, accept: path.startsWith("/api/") ? "application/json" : "text/html" } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, body: path.startsWith("/api/") && res.statusCode !== 404 ? JSON.parse(body) : body }));
    });
    req.on("error", reject);
    req.end();
  });
}

const text = (result) => result.content.map((c) => c.text).join("\n");
const call = (ai, name, args = {}) => ai.client.callTool({ name, arguments: args });

test("wridge (npm): hub, forwarding, takeover, and only the frontend's tools, skills and pages", async () => {
  const a = await startAI("first");

  // tools and guide of this edition only
  const tools = (await a.client.listTools()).tools.map((t) => t.name);
  for (const n of ["design_map", "get_document_info", "create_frame", "get_tokens", "run_batch", "get_skill", "use_file"]) assert.ok(tools.includes(n), n);
  for (const n of ["code_graph", "project_memory", "tasks", "report", "load_test"]) assert.ok(!tools.includes(n), n);
  const guide = a.client.getInstructions();
  assert.match(guide, /## Skills/);
  assert.doesNotMatch(guide, /code_graph|project_memory|Start server|cliPath/);
  const describe = text(await call(a, "describe_tool"));
  assert.doesNotMatch(describe, /^code_graph:/m);
  assert.match(describe, /^map_component:/m);

  // starting put the Figma plugin in its one place on this computer, marked with this version
  assert.ok(["manifest.json", "code.js", "ui.html"].every((f) => existsSync(join(HOME, "figma-plugin", f))));
  assert.equal(JSON.parse(readFileSync(join(HOME, "figma-plugin", "wridge-version.json"), "utf8")).version, VERSION);

  // the 18 skills, and nothing app-only in them
  const index = text(await call(a, "get_skill"));
  for (const n of FRONTEND_SKILLS) assert.match(index, new RegExp(`\\b${n}\\b`), n);
  assert.doesNotMatch(index, /\b(seo|code-graph|backend-security|reports-tasks)\b/);
  assert.doesNotMatch(text(await call(a, "get_skill", { name: "design-to-code" })), /code_graph/);
  assert.equal((await call(a, "get_skill", { name: "seo" })).isError, true);

  // the first one is the hub: dashboard and API on the spare port
  let s = (await get("/api/status")).body;
  assert.equal(s.edition, "frontend");
  assert.equal(s.pid, a.pid);
  assert.equal(s.skillCount, 18);
  const home = (await get("/")).body;
  assert.match(home, /<html[^>]*data-edition="frontend"/);
  assert.doesNotMatch(home, /<!-- \/?app -->|href="\/code"|id="restart-btn"|id="stop-btn"|id="k-mcp"/);
  assert.match(home, /npx @warayut\/wridge plugin/);
  // everything the pages load is served (ui.js loads the Lottie player; skills.html the icon set)
  for (const page of ["/", "/skills", "/nope"]) {
    const html = (await get(page)).body;
    for (const [, src] of html.matchAll(/(?:src|href)="(\/[^"#?]+\.(?:js|css))"/g)) assert.equal((await get(src)).status, 200, `${page} loads ${src}`);
  }
  for (const src of ["/vendor/lottie.min.js", "/lottie/logo-intro.json", "/stickers/thinking.png", "/fonts.css"]) assert.equal((await get(src)).status, 200, src);
  assert.equal((await get("/graph")).status, 404);
  assert.equal((await get("/api/code/projects")).status, 404);

  // a second AI app sends its calls to the hub
  const b = await startAI("second");
  assert.match(text(await call(b, "get_document_info")), /not connected/);
  const plugin = await startFakePlugin(WS, { fileName: "Shop" });
  assert.equal(plugin.statuses.at(-1).edition, "frontend", "the plugin window is told it is the npm edition");
  const info = JSON.parse(text(await call(b, "get_document_info")));
  assert.equal(info.fileName, "Shop");
  assert.equal(JSON.parse(text(await call(a, "get_document_info"))).fileName, "Shop");
  s = (await get("/api/status")).body;
  assert.equal(s.sessions, 2);
  assert.equal(s.pluginConnected, true);
  assert.ok(s.history.some((h) => h.tool === "get_document_info" && h.ok));

  // the hub's app closes: the second one becomes the hub by itself (no tool call needed), so the plugin
  // and the dashboard come back at once
  const closed = new Promise((r) => plugin.ws.once("close", r));
  await a.client.close();
  await closed;
  const until = Date.now() + 8000;
  s = null;
  while (Date.now() < until && s?.pid !== b.pid) {
    await new Promise((r) => setTimeout(r, 250));
    s = await get("/api/status").then((r) => r.body, () => null);
  }
  assert.equal(s?.pid, b.pid, "the second AI app took over without a tool call");
  assert.match(text(await call(b, "get_document_info")), /not connected/);
  const again = await startFakePlugin(WS, { fileName: "Shop v2" });
  assert.equal(JSON.parse(text(await call(b, "get_document_info"))).fileName, "Shop v2");
  await again.close();
});

test("wridge (npm) never takes the wridge app's ports by itself", async () => {
  // a stand-in for the wridge app (its status has no edition) on other spare ports, which then stops
  const [ws, http] = [4765, 4766];
  let asked = 0;
  const app = createServer((req, res) => {
    asked++;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ version: "1.11.0", ports: { plugin: ws, http } }));
  });
  await new Promise((r) => app.listen(http, "127.0.0.1", r));
  const c = await startAI("ai-c", { ws, http });
  const until = Date.now() + 5000;
  while (!asked && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  assert.ok(asked, "it found the app");
  await new Promise((r) => { app.close(r); app.closeAllConnections(); });
  await new Promise((r) => setTimeout(r, 4500)); // two of the follower's watch rounds
  const free = await new Promise((resolve) => {
    const req = request({ host: "127.0.0.1", port: http, path: "/api/status" }, (res) => { res.resume(); resolve(false); });
    req.on("error", (e) => resolve(e.code === "ECONNREFUSED"));
    req.end();
  });
  assert.ok(free, "the app's ports stay free for the app to restart");
  await c.client.close();
});
