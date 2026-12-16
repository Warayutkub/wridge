// The part of the Node engine every edition shares: the Figma plugin socket, the tools and the meta tools
// (run_batch, call_tool, describe_tool, get_skill, use_file), profiles, the guide and the MCP server.
// index.mjs (the app engine) adds the code graph, pages and the rest of the HTTP API on top;
// packages/frontend (the npm package `@warayut/wridge`) adds stdio MCP and a small dashboard.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebSocketServer } from "ws";
import { z } from "zod";
import { createFileGuard } from "./guards.mjs";
import { createPairing } from "./pairing.mjs";
import { editionText, loadSkills, skillIndex } from "./skills.mjs";
import { defineTools } from "./tools.mjs";

export const COMMAND_TIMEOUT_MS = 30_000;

export function newDay() {
  return { day: new Date().toDateString(), count: 0, errors: 0, totalMs: 0 };
}

/**
 * @param {object} o
 * @param {number} o.httpPort      where the dashboard is (sent to the plugin, named in messages)
 * @param {string} o.version
 * @param {string} o.guidePath     AI_GUIDE.md
 * @param {string} o.skillsDir     skills/
 * @param {"app"|"frontend"} [o.edition]  which text of the guide and skills (editionText)
 * @param {string[]} [o.skillNames]       only these skills (the frontend's 18); all when left out
 * @param {object} [o.appTools]           tools-app.mjs: the app-only tools
 * @param {(...args) => void} [o.log]
 * @param {() => void} [o.onShowApp]      the plugin's "Open wridge" button
 * @param {object} [o.pairing]            pairing.mjs createPairing(): which plugin windows may get commands
 */
export function createBridge({ httpPort, version, guidePath, skillsDir, edition = "app", skillNames = null, appTools, log = () => {}, onShowApp = () => {}, pairing = createPairing() }) {
  const state = { startedAt: Date.now(), paused: false, history: [], fileName: null, today: newDay() };

  function record(entry) {
    state.history.unshift(entry);
    if (state.history.length > 50) state.history.length = 50;
    if (state.today.day !== new Date().toDateString()) state.today = newDay();
    state.today.count++;
    state.today.totalMs += entry.ms;
    if (!entry.ok) state.today.errors++;
  }

  // Read on every use so edits to the guide and skills apply without a restart.
  function readGuide() {
    try {
      return editionText(readFileSync(guidePath, "utf8"), edition);
    } catch {
      return "AI_GUIDE.md is missing from the wridge folder.";
    }
  }
  const skills = () => {
    const all = loadSkills(skillsDir, edition);
    return skillNames ? all.filter((s) => skillNames.includes(s.name)) : all;
  };

  // The dashboard shows which Figma file the plugin is in; ask once per connection.
  let fileNameRequest = null;
  function refreshFileName() {
    if (state.fileName || fileNameRequest || !pluginConnected()) return;
    fileNameRequest = send("get_document_info", {}, 10_000)
      .then((info) => (state.fileName = info.fileName ?? null))
      .catch(() => {})
      .finally(() => (fileNameRequest = null));
  }

  // ---- Figma plugin (WebSocket) ----
  // The plugin can be open in several files at once (a Figma design file and a FigJam board). Commands go
  // to the active one: the first window to connect, or the one the AI picked with use_file. Writes still need a
  // get_document_info check of that file first (guards.mjs), so switching never writes to the wrong file.
  // A window that connects (or reconnects after Figma throttled it in the background) never takes over an
  // open active one: only use_file switches, so the file in use never changes behind the AI's back.

  const plugins = new Map(); // socket → { fileName, editorType, at }: paired windows, the only ones given commands
  const waiting = new Map(); // socket → { hello, at }: windows not paired yet (pairing.mjs)
  let plugin = null; // the active socket
  const pending = new Map(); // command id → { resolve, reject, timer, socket }

  const wsHttp = createServer((_req, res) => res.writeHead(426).end());
  const wss = new WebSocketServer({
    server: wsHttp,
    // The plugin iframe sends Origin "null"; refusing real origins stops web pages from driving Figma.
    verifyClient: ({ origin }) => !origin || origin === "null",
  });

  // ws re-emits the underlying server's errors; listen() already reports them.
  wss.on("error", () => {});

  const isOpen = (socket) => socket && socket.readyState === socket.OPEN;
  // Bumped when a window closes or use_file switches: the file guard re-reads the open file name then.
  let epoch = 1;
  function setActive(socket) {
    if (plugin !== socket) epoch++;
    plugin = socket;
    state.fileName = socket ? plugins.get(socket)?.fileName ?? null : null;
    notifyPlugin();
  }
  // What is open where, for get_document_info, use_file and the dashboard.
  function openFiles() {
    return [...plugins].filter(([s]) => isOpen(s)).map(([s, info]) => ({ fileName: info.fileName, editorType: info.editorType ?? "figma", active: s === plugin }));
  }

  // A paired window joins the open files: active if none is, as before pairing existed.
  function admit(socket, hello, at) {
    waiting.delete(socket);
    plugins.set(socket, { fileName: hello.fileName ?? null, editorType: hello.editorType ?? "figma", at });
    if (isOpen(plugin)) notifyPlugin();
    else setActive(socket);
    log(`  ${hello.editorType === "figjam" ? "FigJam" : "Figma"} file: ${hello.fileName}`);
  }

  // What the plugin window shows besides "wridge": the npm edition says so; the app adds nothing (so its
  // messages stay as the Rust server's).
  const tag = edition === "app" ? {} : { edition };

  // Until it is paired a window may only say hello (with its token), try a code, and ask to see the code.
  let lastShowCode = 0;
  function onUnpaired(socket, msg) {
    const w = waiting.get(socket);
    if (msg.type === "show-app" && w.hello) {
      // the plugin's "Show the code": opens the page that shows it (the dashboard, or the app's window).
      // At most once every 3 s, so a web page that opened this port can't keep opening windows.
      if (Date.now() - lastShowCode < 3000) return;
      lastShowCode = Date.now();
      return onShowApp();
    }
    if (msg.type === "hello") {
      w.hello = msg;
      if (pairing.isPaired(msg.token)) return admit(socket, msg, w.at);
      const c = pairing.code();
      log(c ? `  Figma plugin needs pairing — code ${c.code} (also on http://localhost:${httpPort})` : `  Figma plugin needs pairing — locked for ${pairing.lockedFor()} s after wrong codes`);
      return socket.send(JSON.stringify(c ? { type: "pair", ...tag } : { type: "pair", error: "locked", seconds: pairing.lockedFor(), ...tag }));
    }
    if (msg.type === "pair" && w.hello) {
      const r = pairing.tryCode(msg.code);
      if (!r.token) {
        log(`  Figma plugin pairing: ${r.error === "locked" ? `wrong code, locked for ${r.seconds} s` : "wrong code"}`);
        return socket.send(JSON.stringify({ type: "pair", ...r, ...tag }));
      }
      log("  Figma plugin paired with this computer");
      socket.send(JSON.stringify({ type: "paired", token: r.token }));
      admit(socket, w.hello, w.at);
    }
  }

  wss.on("connection", (socket) => {
    waiting.set(socket, { hello: null, at: Date.now() });
    log("Figma plugin connected");

    socket.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (waiting.has(socket)) return onUnpaired(socket, msg);
      if (msg.type === "hello") {
        // Sent by the plugin window on connect: which file, and whether it is Figma or FigJam.
        plugins.set(socket, { ...plugins.get(socket), fileName: msg.fileName ?? null, editorType: msg.editorType ?? "figma" });
        if (socket === plugin) state.fileName = msg.fileName ?? null;
        log(`  ${msg.editorType === "figjam" ? "FigJam" : "Figma"} file: ${msg.fileName}`);
        return notifyPlugin();
      }
      if (msg.type === "show-app") return onShowApp(); // the plugin's "Open wridge"
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) entry.reject(new Error(msg.error));
      else entry.resolve(msg.result);
    });

    socket.on("close", () => {
      const unpaired = waiting.get(socket);
      if (waiting.delete(socket)) return log(`Figma plugin disconnected${unpaired.hello?.fileName ? ` (${unpaired.hello.fileName})` : ""}`);
      const info = plugins.get(socket);
      plugins.delete(socket);
      epoch++;
      log(`Figma plugin disconnected${info?.fileName ? ` (${info.fileName})` : ""}`);
      for (const [id, entry] of pending) {
        if (entry.socket !== socket) continue;
        clearTimeout(entry.timer);
        entry.reject(new Error("Figma plugin disconnected"));
        pending.delete(id);
      }
      if (plugin === socket) {
        // fall back to the most recently connected window that is still open
        const next = [...plugins].filter(([s]) => isOpen(s)).sort((a, b) => b[1].at - a[1].at)[0]?.[0] ?? null;
        setActive(next);
      }
    });
  });

  function rejectAllPending(reason) {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      pending.delete(id);
    }
  }

  const pluginConnected = () => isOpen(plugin);

  // Windows waiting to pair (that said hello) and the code to type, for the dashboard and the AI; null if none.
  function pairingInfo() {
    const n = [...waiting].filter(([s, w]) => w.hello && isOpen(s)).length;
    if (!n) return null;
    const c = pairing.code();
    return c ? { code: c.code, expiresAt: c.expiresAt, waiting: n } : { code: null, lockedFor: pairing.lockedFor(), waiting: n };
  }

  // Status for every plugin window (paused, dashboard link, and whether the AI is using that file).
  function notifyPlugin() {
    for (const socket of plugins.keys()) {
      if (isOpen(socket)) socket.send(JSON.stringify({ type: "status", paused: state.paused, dashboard: `http://localhost:${httpPort}`, active: socket === plugin, files: plugins.size, ...tag }));
    }
  }

  // use_file: point commands at another open file (by name, or "figma" / "figjam").
  function useFile(name) {
    const want = String(name ?? "").trim().toLowerCase();
    const match = [...plugins].filter(([s]) => isOpen(s)).find(([, i]) => (i.fileName ?? "").toLowerCase() === want)
      ?? [...plugins].filter(([s]) => isOpen(s)).find(([, i]) => (i.editorType ?? "figma") === want)
      ?? [...plugins].filter(([s]) => isOpen(s)).find(([, i]) => (i.fileName ?? "").toLowerCase().includes(want));
    if (!match) throw new Error(`No open file matches "${name}". Open: ${openFiles().map((f) => `${f.fileName} (${f.editorType})`).join(", ") || "none — run the wridge plugin in Figma or FigJam"}`);
    setActive(match[0]);
    return { active: match[1].fileName, editorType: match[1].editorType ?? "figma", openFiles: openFiles(), next: "Call get_document_info before changing anything in it." };
  }

  function send(command, params = {}, timeoutMs = COMMAND_TIMEOUT_MS) {
    if (!pluginConnected()) {
      const p = pairingInfo();
      return Promise.reject(new Error(
        !p ? "Figma plugin is not connected — open Figma and run Plugins → Development → wridge"
          : p.code ? `The wridge plugin in Figma is waiting to pair with this computer (once). Ask the user to type ${p.code} in the plugin window — the code is also on http://localhost:${httpPort}. A plugin window with no code box is out of date: update wridge, then reopen the plugin.`
          : `Pairing the wridge plugin is locked for ${p.lockedFor} s after wrong codes. Then reopen the plugin in Figma and type the new code.`,
      ));
    }
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Figma did not respond to "${command}" within ${timeoutMs / 1000}s`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer, socket: plugin });
      plugin.send(JSON.stringify({ id, command, params }));
    }).then((result) => {
      // With more than one file open, say which ones and which is in use.
      if (command === "get_document_info" && result && typeof result === "object" && plugins.size > 1) return { ...result, openFiles: openFiles() };
      return result;
    });
  }

  /** Closes every plugin window's socket and both servers' sockets (not the HTTP server: its owner does). */
  function closePlugins(reason) {
    rejectAllPending(reason);
    for (const socket of [...plugins.keys(), ...waiting.keys()]) socket.close();
    wss.close();
    wsHttp.close();
  }

  // ---- tools ----

  // Figma writes only reach the file the AI checked (guards.mjs); plugin-side guards live in code.ts.
  const TOOLS = defineTools(createFileGuard(send, { epoch: () => epoch }), appTools);
  const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

  // Some MCP clients hand the model prefixed names (e.g. "mcp_wara-bridge_create_frame").
  function findTool(name) {
    return TOOL_MAP.get(name) ?? TOOL_MAP.get(String(name).replace(/^.*?wara[-_]bridge[_:.\-/]+/i, ""));
  }

  // "$hero" → the hero step's id; "$hero.width" → a property; "$0.id" → by step index.
  const REF = /^\$(\w+)((?:\.\w+)*)$/;

  function resolveRefs(value, results) {
    if (typeof value === "string") {
      const m = REF.exec(value);
      if (!m) return value;
      if (!(m[1] in results)) throw new Error(`Unknown reference ${value} — no earlier step named "${m[1]}"`);
      let out = results[m[1]];
      if (!m[2]) return out && typeof out === "object" && "id" in out ? out.id : out;
      for (const key of m[2].slice(1).split(".")) out = out?.[key];
      if (out === undefined) throw new Error(`Reference ${value} resolved to nothing`);
      return out;
    }
    if (Array.isArray(value)) return value.map((v) => resolveRefs(v, results));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveRefs(v, results)]));
    }
    return value;
  }

  function resultValue(result) {
    const first = result.content?.[0];
    if (!first) return null;
    if (first.type === "image") return "[image]";
    try {
      return JSON.parse(first.text);
    } catch {
      return first.text;
    }
  }

  const batchTool = {
    name: "run_batch",
    description:
      'Run many tools in order in ONE call. Name a step with "as" and reference its result later: "$hero" (its id), "$hero.width", or by index "$0". Use this to build whole sections instead of writing scripts.',
    inputSchema: {
      steps: z
        .array(
          z.object({
            tool: z.string(),
            args: z.record(z.string(), z.unknown()).default({}),
            as: z.string().regex(/^\w+$/).optional(),
          }),
        )
        .min(1)
        .max(500),
      stopOnError: z.boolean().default(true),
    },
    async run({ steps, stopOnError }) {
      const results = {};
      const summary = [];
      let failed = 0;
      for (const [i, step] of steps.entries()) {
        try {
          const t = findTool(step.tool);
          if (!t || META_TOOLS.has(t.name)) throw new Error(`Unknown tool "${step.tool}" — see describe_tool or "wara list"`);
          const parsed = z.object(t.inputSchema).safeParse(resolveRefs(step.args, results));
          if (!parsed.success) throw new Error(z.prettifyError(parsed.error));
          const result = await t.run(parsed.data);
          const value = resultValue(result);
          if (result.isError) throw new Error(String(value));
          results[i] = value;
          if (step.as) results[step.as] = value;
          summary.push({ step: i, tool: step.tool, as: step.as, id: value?.id });
        } catch (err) {
          failed++;
          summary.push({ step: i, tool: step.tool, as: step.as, error: err.message });
          if (stopOnError) break;
        }
      }
      const refs = Object.fromEntries(steps.filter((s) => s.as && results[s.as]).map((s) => [s.as, results[s.as]?.id]));
      const payload = { completed: summary.length - failed, failed, total: steps.length, refs, steps: summary };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        isError: failed > 0 && stopOnError,
      };
    },
  };

  const callTool = {
    name: "call_tool",
    description:
      "Call any wridge tool by name, including ones not listed in this session (see the instructions for their names). Use describe_tool first if unsure of its parameters.",
    inputSchema: { name: z.string(), args: z.record(z.string(), z.unknown()).default({}) },
    async run({ name, args }) {
      const t = findTool(name);
      if (!t || META_TOOLS.has(t.name)) throw new Error(`Unknown tool "${name}" — see describe_tool`);
      const parsed = z.object(t.inputSchema).safeParse(args);
      if (!parsed.success) throw new Error(`${z.prettifyError(parsed.error)}\nExpected: ${JSON.stringify(toolSchema(t))}`);
      return t.run(parsed.data);
    },
  };

  const describeTool = {
    name: "describe_tool",
    description: "Show a tool's description and parameters (JSON schema). Without a name, list every tool.",
    inputSchema: { name: z.string().optional() },
    async run({ name }) {
      if (!name) return textResult(TOOLS.filter((t) => !META_TOOLS.has(t.name)).map((t) => `${t.name}: ${t.description}`).join("\n"));
      const t = findTool(name);
      if (!t) throw new Error(`Unknown tool "${name}"`);
      return textResult(JSON.stringify({ name: t.name, description: t.description, parameters: toolSchema(t) }));
    },
  };

  const getSkill = {
    name: "get_skill",
    description: "Load a skill (design/coding method) by name before doing the matching work. Without a name, list skills.",
    inputSchema: { name: z.string().optional() },
    async run({ name }) {
      const all = skills();
      if (!name) return textResult(skillIndex(all));
      const skill = all.find((s) => s.name === name);
      if (!skill) throw new Error(`Unknown skill "${name}". Available: ${all.map((s) => s.name).join(", ")}`);
      return textResult(skill.body);
    },
  };

  const useFileTool = {
    name: "use_file",
    description: "Switch which open file wridge talks to when the plugin is open in more than one (e.g. a Figma design file and a FigJam board). Pass the file name, or \"figma\" / \"figjam\". get_document_info lists the open files. Check the file (get_document_info) again before changing it.",
    inputSchema: { file: z.string().min(1).describe('File name, or "figma" / "figjam"') },
    run: async ({ file }) => textResult(JSON.stringify(useFile(file))),
  };
  TOOLS.push(useFileTool);
  TOOL_MAP.set(useFileTool.name, useFileTool);

  const META_TOOLS = new Set([batchTool.name, callTool.name, describeTool.name, getSkill.name]);
  for (const t of [batchTool, callTool, describeTool, getSkill]) {
    TOOLS.push(t);
    TOOL_MAP.set(t.name, t);
  }

  function textResult(text) {
    return { content: [{ type: "text", text }] };
  }

  function toolSchema(t) {
    return z.toJSONSchema(z.object(t.inputSchema), { io: "input" });
  }

  function profileTools(profile) {
    if (profile === "all") return TOOLS;
    if (profile === "design") {
      const elsewhere = new Set([...PROFILES.code, ...PROFILES.prototype].filter((n) => !PROFILES.core.includes(n)));
      return TOOLS.filter((t) => !elsewhere.has(t.name));
    }
    const names = new Set([...(PROFILES[profile] ?? PROFILES.core), ...META_TOOLS]);
    return TOOLS.filter((t) => names.has(t.name));
  }

  function instructions(tools, profile) {
    const shown = new Set(tools.map((t) => t.name));
    const hidden = TOOLS.filter((t) => !shown.has(t.name)).map((t) => t.name);
    const all = skills();
    const area = PROFILE_AREA[profile];
    const listed = area ? all.filter((s) => !s.area || s.area === "both" || s.area === area) : all;
    const others = all.length - listed.length;
    return [
      readGuide(),
      hidden.length ? `## More tools\nNot listed here but callable with call_tool / run_batch (describe_tool shows parameters): ${hidden.join(", ")}` : "",
      listed.length ? `## Skills\nLoad the matching skill with get_skill(name) before starting that kind of work:\n${skillIndex(listed)}${others ? `

${others} more skills (${area === "design" ? "code" : "design"} work) — their names are in the guide above; get_skill() lists them all.` : ""}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  async function runTool(t, args, source) {
    const started = Date.now();
    try {
      if (state.paused) throw new Error(`wridge is paused — resume it at http://localhost:${httpPort}`);
      const result = await t.run(args);
      // Tools like run_batch report failure in the result instead of throwing.
      const error = result.isError ? String(result.content?.[0]?.text ?? "failed").slice(0, 500) : undefined;
      record({ time: started, source, tool: t.name, ok: !result.isError, ms: Date.now() - started, error });
      return result;
    } catch (err) {
      record({ time: started, source, tool: t.name, ok: false, ms: Date.now() - started, error: err.message });
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  }

  /** An MCP server with the profile's tools; `run(t, args)` runs one (default: here, recorded as "MCP"). */
  function createMcpServer(profile, { run = (t, args) => runTool(t, args, "MCP"), tools = profileTools(profile) } = {}) {
    const server = new McpServer({ name: "wridge", version }, { instructions: instructions(tools, profile) });
    for (const t of tools) {
      server.registerTool(t.name, { description: t.description, inputSchema: t.inputSchema }, (args) => run(t, args));
    }
    // Each skill is also a prompt, so users can start it explicitly with /<skill> in their client.
    for (const skill of skills()) {
      server.registerPrompt(
        skill.name,
        { description: skill.description, argsSchema: { task: z.string().optional() } },
        ({ task }) => ({
          messages: [
            {
              role: "user",
              content: { type: "text", text: `${skill.body}\n\n---\nTask: ${task || "Ask me what to work on, then follow this skill."}` },
            },
          ],
        }),
      );
    }
    return server;
  }

  return {
    state, plugins, wss, wsHttp, version, edition,
    readGuide, skills, refreshFileName, openFiles, useFile, send, pluginConnected, pairingInfo, notifyPlugin, rejectAllPending, closePlugins,
    TOOLS, TOOL_MAP, META_TOOLS, findTool, toolSchema, profileTools, instructions, runTool, createMcpServer,
  };
}

// Tool schemas are the largest fixed cost per request, so each profile advertises only what
// its kind of work needs; every other tool stays reachable through call_tool and run_batch.
// A name an edition doesn't have (the frontend has no code_graph) is simply not listed.
const DISCOVER = ["design_map", "get_document_info", "use_file", "get_selection", "get_node", "find_nodes", "export_node_image"];
export const PROFILES = {
  core: [
    ...DISCOVER, "component_usage", "check_flows", "get_styles", "get_variables", "get_components",
    "create_frame", "create_text", "create_rectangle", "create_instance", "create_from_svg",
    "set_auto_layout", "set_sizing", "set_text", "set_text_props", "set_fill", "set_props", "set_image_fill",
    "move_to_parent", "delete_node", "select_nodes", "create_section", "project_memory", "tasks", "report",
    "get_design_context", "get_tokens", "export_assets", "motion_read", "motion_animate", "motion_to_lottie", "motion_check", "motion_tokens", "motion_to_code",
    // Listed here too: sessions on this profile fix code as well, and an unlisted tool loses to Grep.
    "code_graph",
  ],
  code: [...DISCOVER, "code_graph", "code_graph_update", "code_graph_note", "create_lottie", "motion_read", "motion_animate", "motion_to_lottie", "motion_check", "motion_tokens", "motion_to_code", "code_design_sync", "project_knowledge", "project_memory", "tasks", "report", "load_test", "component_usage", "get_design_context", "get_tokens", "export_assets", "get_component_map", "map_component", "get_prototype", "get_components", "get_variables", "get_styles", "scan_design_values"],
  // FigJam boards: system design with the code and data graphs at hand.
  figjam: ["get_document_info", "use_file", "figjam_diagram", "board_map", "create_sticky", "create_shape", "create_connector", "create_text", "create_section", "move_resize", "set_text", "delete_node", "code_graph", "project_memory"],
  prototype: [...DISCOVER, "check_flows", "get_prototype", "add_interaction", "remove_interactions", "set_flow_start", "set_scroll", "select_nodes", "project_memory", "code_graph"],
};

// Design sessions list design skills, code sessions code skills (area front matter); the rest stay loadable.
const PROFILE_AREA = { core: "design", prototype: "design", code: "code" };
