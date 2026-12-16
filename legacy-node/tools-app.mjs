// The tools only the wridge app serves: the code graph, project knowledge and memory, tasks, reports and
// load tests. tools.mjs calls these at their place in the tool list (defineTools(send, app)), so the order
// stays the one server/app/src/tools.rs mirrors. The wridge-frontend edition leaves this file out, so it
// never loads the code graph, tree-sitter or node:sqlite.
import { z } from "zod";
import { openGraph, updateGraph } from "./codegraph/build.mjs";
import { syncDesign } from "./codegraph/design.mjs";
import { getKnowledge, listKnowledge, saveKnowledge, setFact } from "./codegraph/knowledge.mjs";
import { decide as memoryDecide, find as memoryFind, handoff as memoryHandoff, note as memoryNote, overview as memoryOverview } from "./codegraph/memory.mjs";
import { writeNote } from "./codegraph/notes.mjs";
import { readNote, restoreNote, trashNote, writeNote as writeBrainNote } from "./codegraph/brain.mjs";
import { QUERIES, graph as codeGraph, runQuery } from "./codegraph/query.mjs";

/** code_graph, code_graph_update, code_graph_note */
export function codeGraphTools({ tool, text }) {
  // ---- code graph (runs in the server, no Figma needed) ----

  tool(
    "code_graph",
    "Ask the code graph of a project instead of opening files, and before writing code: what exists to reuse (find also searches tables/columns) and what a change affects (impact). overview | find <text> | file <path> | used_by <target> | uses <target> | impact <target> | route </url or ScreenWidget> | design (Figma components ↔ code) | tokens [token] (design tokens: where used, unused, raw colors, differs from Figma) | notes (AI-written notes: stale ones, and where a note is missing) | data (tables/views/functions from migrations, SQL files or schema strings in code; RLS, who reads/writes them, drift) | table <name> (columns, indexes, relations, policies, every query using it) | flows [name] (agreed behaviour from docs/flows/, ⚠ steps whose code is gone, and drafts for entry points no flow covers — read the flow before exploring code) | trace <route or symbol> (live: calls, tables read/written, packages from there). Target = symbol name (Button), path (components/ui/button.tsx), path#Name, route, or for impact a table / table.column (orders.status). Updates itself for changed files first.",
    {
      projectDir: z.string().describe("Absolute path of the code project"),
      query: z.enum(QUERIES),
      target: z.string().optional(),
      depth: z.number().int().min(1).max(8).optional().describe("impact: reverse-dependency levels (default 3); route: render-tree depth (default 3)"),
      limit: z.number().int().min(5).max(500).default(40),
    },
    async ({ projectDir: dir, query, target, depth, limit }) => {
      const { db, info } = await openGraph(dir);
      try {
        const head = info.gitignore?.added ? `(added ${info.gitignore.pattern} to ${info.gitignore.gitignore})\n` : "";
        return { content: [{ type: "text", text: head + runQuery(db, query, target, { depth, limit, root: dir }) }] };
      } finally {
        db.close();
      }
    },
  );

  tool(
    "code_graph_update",
    "Build or refresh <projectDir>/.wara/code-graph.db (adds .wara/ to .gitignore first). code_graph already refreshes itself; use this for the first build, after big changes, or force=true to re-parse everything.",
    { projectDir: z.string().describe("Absolute path of the code project"), force: z.boolean().default(false) },
    async ({ projectDir: dir, force }) => text(await updateGraph(dir, { force })),
  );

  tool(
    "code_graph_note",
    "Save what a folder, file or symbol is FOR (purpose, rules, caveats) — 1-3 sentences, not a summary of the code. Target: dir:<folder> | <file path> | path#Name | unique symbol name. Empty text deletes. Notes show up in code_graph answers and are flagged stale when that code changes.",
    {
      projectDir: z.string().describe("Absolute path of the code project"),
      target: z.string(),
      text: z.string().max(1200),
    },
    async ({ projectDir: dir, target, text: note }) => {
      const { db } = await openGraph(dir);
      try {
        return text(writeNote(db, codeGraph(db), target, note));
      } finally {
        db.close();
      }
    },
  );
}

/** code_design_sync, project_knowledge, tasks, report, load_test, project_memory */
export function projectTools({ tool, send, text, plain }) {
  tool(
    "code_design_sync",
    "Copy the open Figma file's components and Foundations/variable tokens into the project's code graph (needs the Figma plugin). Then code_graph design / tokens can link them to code even when Figma is closed.",
    { projectDir: z.string().describe("Absolute path of the code project") },
    async ({ projectDir: dir }) => {
      const { db } = await openGraph(dir);
      try {
        return text(await syncDesign(db, send));
      } finally {
        db.close();
      }
    },
  );

  tool(
    "project_knowledge",
    "Researched guidance for this project's tools, stored in <project>/.wara/knowledge/<topic>/<tool>@<major>.md (gitignored). list: the detected stack (package.json / go.mod versions), project facts, saved notes, stale ones, and with topic the tools still missing a note. get: one note. save: after researching (official docs first; 1–2 searches, ≤ 3 fetched pages — release/advisory pages and the needed guide section, not whole manuals), a short note with its source URLs. fact: store a user's answer about the project (key + value, e.g. deploy, redis, ci; empty value deletes) so it is asked only once. Reuse notes/facts instead of searching or asking again; re-research only when missing or stale.",
    {
      projectDir: z.string().describe("Absolute path of the code project"),
      action: z.enum(["list", "get", "save", "fact"]),
      key: z.string().optional().describe('fact: e.g. "deploy", "redis", "queue", "ci"'),
      value: z.string().optional().describe('fact: the user\'s answer, e.g. "VPS + Docker Compose, 1 server"'),
      topic: z.string().optional().describe('e.g. "security", "cache"'),
      tool: z.string().optional().describe('Package / module as in the stack list, e.g. "next", "github.com/gofiber/fiber"'),
      version: z.string().optional().describe("save: defaults to the detected version"),
      content: z.string().max(8000).optional().describe("save: the rules for this tool at this version — concrete APIs and settings, not generic advice"),
      sources: z.array(z.string().url()).optional().describe("save: URLs the note is based on (at least one)"),
    },
    async ({ projectDir: dir, action, key, value, topic, tool: name, version, content, sources }) => {
      if (action === "list") return text(listKnowledge(dir, topic));
      if (action === "fact") {
        if (!key || value === undefined) throw new Error("fact needs key and value");
        return text(setFact(dir, key, value));
      }
      if (!topic || !name) throw new Error("topic and tool are required for get/save");
      if (action === "get") return text(getKnowledge(dir, topic, name));
      if (!content || !sources?.length) throw new Error("save needs content and at least one source URL");
      return text(saveKnowledge(dir, { topic, tool: name, version, content, sources }));
    },
  );

  tool(
    "tasks",
    "The project's task board, shared with the person (wridge → Tasks; file docs/tasks/board.json). list (filters: status, label, from, query) · get id · add tasks[] · update id + set · move id + status (+ index) · tick id + subtask · note id + text · accept / skip id (+ text = the reason) · remove id. Found something to fix while checking? add it with change {where, old, new} and from \"<check> · <date>\": it waits in Review until the person accepts; after accept make the change, then move it to done. Never raise a skipped one again (list status: skipped shows the reasons). Before first use: get_skill(\"reports-tasks\").",
    {
      projectDir: z.string().describe("Absolute path of the project"),
      action: z.enum(["list", "get", "add", "update", "move", "tick", "note", "accept", "skip", "remove"]),
      id: z.string().optional().describe('e.g. "T-3"'),
      tasks: z
        .array(
          z.object({
            title: z.string(),
            description: z.string().optional().describe("Markdown"),
            status: z.enum(["todo", "doing", "review", "done"]).optional().describe("default todo; review when change is given"),
            labels: z.array(z.string()).optional(),
            subtasks: z.array(z.string()).optional(),
            links: z.array(z.string()).optional().describe("file:line, docs/flows/x.md, figma:12:34, a PR or https URL"),
            due: z.string().optional(),
            who: z.string().optional().describe("who does it: AI or a name"),
            from: z.string().optional().describe('the batch, e.g. "AI check · 7 Nov"'),
            change: z.object({ where: z.string().optional(), old: z.string(), new: z.string() }).optional().describe("a suggested edit the person accepts or skips"),
          }),
        )
        .optional()
        .describe("add: one or more tasks"),
      set: z.record(z.string(), z.any()).optional().describe("update: the fields to replace (names as in tasks[])"),
      status: z.enum(["todo", "doing", "review", "done", "skipped", "all"]).optional().describe("move: the new column · list: filter (skipped are hidden unless asked)"),
      index: z.number().int().min(0).optional().describe("move: position in the column"),
      subtask: z.number().int().min(1).optional().describe("tick: its number, as get shows"),
      done: z.boolean().optional().describe("tick: false unticks"),
      text: z.string().max(2000).optional().describe("note: the note · skip: the reason"),
      label: z.string().optional().describe("list filter"),
      from: z.string().optional().describe("list filter: the batch name contains this"),
      query: z.string().optional().describe("list filter: words in title or description"),
    },
    async () => {
      throw new Error("Tasks need the Rust engine — switch to Rust in wridge → Settings → Server");
    },
  );

  tool(
    "report",
    "Reports the person reads in wridge → Reports and exports as image or PDF — no Figma needed (docs/reports/<name>.json). write: report {title, subtitle?, eyebrow?, status?, theme?, rows: [block | [block, block] (≤3 side by side)]}; blocks: header, stats, compare, chart (kind line|bars|hbars|stacked|area|donut|pie|scatter|gauge|heatmap|funnel), board, table (preset basic|status|numbers|progress|compare|grouped), timeline, callout, checklist, flow, text, image, tasks (live from the Tasks board: {type: \"tasks\", filter: {from|label|status}}), divider. Send content only — colors, fonts, sizes and layout have defaults; set theme / block style / item colors only when asked. theme: save tokens under name, then \"theme\": \"<name>\". list · get name · remove name · export name + format png|pdf. Load get_skill(\"reports-tasks\") for each block's fields before the first report.",
    {
      projectDir: z.string().describe("Absolute path of the project"),
      action: z.enum(["list", "get", "write", "remove", "theme", "export"]),
      name: z.string().optional().describe("file name in docs/reports/ (write: defaults to the title)"),
      report: z.record(z.string(), z.any()).optional().describe("write: {title, rows: [...]} — see the skill for each block"),
      mode: z.enum(["create", "replace"]).optional().describe("write: default create (fails if the name exists)"),
      theme: z.record(z.string(), z.any()).optional().describe('theme: tokens to save under name, e.g. {"accent": "#7A3BC4"}'),
      format: z.enum(["png", "pdf"]).optional().describe("export: default png"),
    },
    async () => {
      throw new Error("Reports need the Rust engine — switch to Rust in wridge → Settings → Server");
    },
  );

  tool(
    "load_test",
    "Load-test the project with k6 (the person gets it once — Download k6 in wridge Settings, or an install; action check tells how; never download it yourself). The script (tests/load/<flow>.js, written per get_skill(\"scale-traffic\")) takes the base URL from __ENV.BASE_URL. run starts it in the background and answers at once with a run id; status shows progress and, once k6 ends, the numbers and a report it wrote to wridge → Reports (add your findings to that report after). stop ends a run. Guarded: only local or staging targets, at most 2000 virtual users and 30 minutes — anything beyond needs confirmed: true after the person agreed. Before every run, tell the person the four limits from the skill.",
    {
      projectDir: z.string().describe("Absolute path of the project"),
      action: z.enum(["check", "run", "status", "stop"]).default("run"),
      script: z.string().optional().describe("run: the k6 script, relative to the project, e.g. tests/load/booking.js"),
      target: z.string().optional().describe("run: base URL the script hits, e.g. http://localhost:3000 (passed as BASE_URL)"),
      run: z.string().optional().describe("status / stop: the run id (status without one: the latest run)"),
      confirmed: z.boolean().optional().describe("run: the person agreed to a non-local target or a run above the limits"),
    },
    async () => {
      throw new Error("Load tests need the Rust engine — switch to Rust in wridge → Settings → Server");
    },
  );

  tool(
    "project_memory",
    `What was agreed and where work stands, kept outside the chat so compaction or a new session loses nothing — for any project (app, game, book, study…), code or not. overview: open tasks, decision titles, brain tags — start here. find: matching decisions, working notes and brain notes (one line each). decide: a project-level decision the user agreed to → docs/decisions.md. note: a short agreement made while working on a task (.wara). handoff: create/update a task's state; close: true when finished. Brain = the project's knowledge as Markdown files in brain/ that the user reads too (Obsidian-style [[links]]: [[Note]], [[code:path#Name]], [[figma:12:34]], [[roblox:Path]], [[project:Note]]; a front-matter key with links is a named relation, e.g. boss_of: [[CH1]]). read: one whole note + its links and backlinks. write: name + content (mode create | append | replace; replace keeps the old text in the trash). trash: move a note to brain/.trash (restore with path). Only the project of this session; another project only when the user asks. Search before reading; write only what was decided or is hard to find again, not chat trivia. Never open docs/decisions.md or brain/ files whole — use find/read.`,
    {
      projectDir: z.string().describe("Absolute path of the project"),
      action: z.enum(["overview", "find", "decide", "note", "handoff", "read", "write", "trash", "restore"]),
      name: z.string().optional().describe('read/write/trash: note name (file name, title or alias); a subfolder is allowed, e.g. "characters/Nathee"'),
      content: z.string().max(20000).optional().describe("write: Markdown; starts with # Title unless front matter is given"),
      mode: z.enum(["create", "append", "replace"]).optional().describe("write: default create (fails if the note exists)"),
      path: z.string().optional().describe("restore: the trash path that trash returned"),
      query: z.string().optional().describe("find: topic words"),
      includeOld: z.boolean().optional().describe("find: also replaced decisions and closed tasks' notes"),
      task: z.string().optional().describe('note/handoff: short task name, e.g. "edupro Foundations in Figma"'),
      title: z.string().optional().describe("decide: short title"),
      decision: z.string().optional().describe("decide: what was decided, 1–3 sentences"),
      why: z.string().optional().describe("decide: the reason"),
      supersedes: z.string().optional().describe('decide: id it replaces, e.g. "D-3"'),
      text: z.string().max(600).optional().describe("note: the agreement, 1–2 sentences"),
      tags: z.array(z.string()).optional(),
      stage: z.string().optional().describe('handoff: e.g. "5/8 Prototype"'),
      done: z.string().optional(),
      next: z.string().optional(),
      questions: z.string().optional().describe("handoff: what waits on the user"),
      close: z.boolean().optional().describe("handoff: the task is finished"),
    },
    async ({ projectDir: dir, action, name, content, mode, path, query, includeOld, task, title, decision, why, supersedes, text: noteText, tags, stage, done, next, questions, close }) => {
      if (action === "overview") return plain(memoryOverview(dir));
      if (action === "read" || action === "write" || action === "trash") {
        if (!name) throw new Error(`${action} needs name`);
        if (action === "read") {
          const r = readNote(dir, name);
          const links = r.links.map((l) => `${l.rel ? `${l.rel}: ` : ""}${l.kind === "note" ? "" : `${l.kind}:`}${l.target}${l.missing ? " (missing)" : ""}`);
          return plain([`# ${r.note} — ${r.path}`, "", r.text.trim(), "", links.length && `Links: ${links.join(" · ")}`, r.backlinks.length && `Linked from: ${r.backlinks.join(" · ")}`].filter(Boolean).join("\n"));
        }
        if (action === "write") return text(writeBrainNote(dir, name, { text: content, mode, tags }));
        return text(trashNote(dir, name));
      }
      if (action === "restore") {
        if (!path) throw new Error("restore needs path (from trash)");
        return text(restoreNote(dir, path));
      }
      if (action === "find") {
        if (!query) throw new Error("find needs query");
        return plain(memoryFind(dir, query, { includeOld }));
      }
      if (action === "decide") {
        if (!title || !decision) throw new Error("decide needs title and decision");
        return plain(memoryDecide(dir, { title, decision, why, tags, supersedes }));
      }
      if (action === "note") {
        if (!noteText) throw new Error("note needs text");
        return plain(memoryNote(dir, { task, text: noteText, tags }));
      }
      if (!task) throw new Error("handoff needs task");
      return plain(memoryHandoff(dir, { task, stage, done, next, questions, close }));
    },
  );
}
