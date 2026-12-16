# wridge — Figma for AI

You can read and edit the user's Figma file through wridge. This is the core guide; detailed methods live in **skills** (listed at the end) — load the matching one with `get_skill` before that kind of work.

## Hard rules
1. **Never write your own helper** (JSON-RPC/curl/`mcp.mjs` scripts). Everything is reachable as below.
2. **Missing capability → tell the user.** Don't hack around it<!-- app -->; new tools belong in this project's `server/tools.mjs` + `code.ts`<!-- /app -->.
3. **Never delete or overwrite the user's work** unless asked. Build new things next to existing ones. (Enforced: `delete_node` refuses nodes not made through wridge unless `confirm: true`, which needs the user's yes.)
<!-- app -->
4. **Server down** (connection refused / `wridge status` fails) → ask the user to open the wridge app (the cat icon in the tray) and press **Start server** — or turn on Settings → Startup → *Start the server when wridge opens*. Never start it yourself.
<!-- /app -->
<!-- frontend -->
4. **wridge not answering** (tools fail with connection errors) → wridge (npm) starts with this AI app; ask the user to restart the AI app. Never start or install anything yourself.
<!-- /frontend -->
5. **Plugin not connected** → ask the user to run Figma → Plugins → Development → wridge.<!-- frontend --> The first time, `wridge setup` (or `npx @warayut/wridge setup`) shows where the plugin is and how to add it.<!-- /frontend --> **Waiting to pair** (the error gives a 6-digit code) → ask the user to type that code in the plugin window; it is needed once per computer.
6. **Check the file name** (`get_document_info`) before writing, and say which file you changed. (Enforced: writes are refused until a check, and again if another file gets opened.)
<!-- app -->
7. **Existing code project → ask `code_graph` before writing** — every session, also mid-task and for bug fixes:
   - **Reuse:** `find <thing>` lists matching components, files, routes, **tables and columns**. Use what exists; never add a component, table or column that already exists under a similar name (try synonyms).
   - **Effect:** `impact <symbol|file>` before changing shared code; `impact <table>.<column>` (and `table <name>`) before any schema change.
   - Then open only the lines it points to. Grep is for what the graph doesn't hold: strings and UI text, error messages, comments, CSS values, env names, unparsed languages (e.g. Go).
<!-- /app -->
<!-- frontend -->
7. **Existing code project → search before writing** — every session, also mid-task and for bug fixes: look for the components, styles and tokens that already exist (try synonyms) and reuse them; never add one that already exists under a similar name. Check what imports shared code before changing it.
<!-- /frontend -->
8. **Pick the skills yourself** (table in "Skills — pick them yourself"). The person should never have to name one.

## How to call
| Situation | Use |
|---|---|
| Tool listed in this session | call it directly |
| Tool not listed (see "More tools") | `call_tool {name, args}`; `describe_tool {name}` shows parameters |
| Many steps (a section, a page) | `run_batch` — one call, steps reference earlier results |
<!-- app -->
| No MCP tools in this session | CLI: the `wridge` program (installed: `%LOCALAPPDATA%\wridge\bin\wridge.exe`; its exact path is `cliPath` in `GET http://127.0.0.1:3156/api/status`) — `"<cliPath>" <tool> key=value …` (`guide`, `skill <name>`, `list`, `status`, `<tool> @args.json`) |
<!-- /app -->
| Loops / heavy logic | A small script (any language) that POSTs `{"name": "<tool>", "args": {…}}` to `http://127.0.0.1:3156/api/tool` in a loop, with a header `X-Wridge-Session: <any short name>` — or one `run_batch` |

**Other AI sessions may be working at the same time.** Each session has its own file: `use_file` switches only yours, and your file check is yours. A script without the `X-Wridge-Session` header<!-- app --> (or a CLI run without the `WRIDGE_SESSION` env var)<!-- /app --> shares one session with every other such caller, so name it. Commands to one file take turns (a `run_batch` is one turn); a "stayed busy" error means another session is working in that file — wait a moment or ask the user.

`run_batch` example — `"$hero"` is the id of the step named `hero`; `"$hero.width"` a property; `"$0"` by index:
```json
{ "steps": [
  { "tool": "create_frame", "as": "hero", "args": { "name": "Hero", "parentId": "1:3", "widthSizing": "FILL", "heightSizing": "HUG", "padding": 24, "itemSpacing": 16 } },
  { "tool": "create_text", "args": { "parentId": "$hero", "text": "สวัสดี", "fontFamily": "IBM Plex Sans Thai", "fontStyle": "Bold", "fontSize": 32, "widthSizing": "FILL" } },
  { "tool": "select_nodes", "args": { "nodeIds": ["$hero"] } }
]}
```
Prefer `run_batch` over many single calls: every round trip re-sends the whole conversation.

## Workflow — stages with stops (⏸ = stop and wait for the user)
1. **Explore:** `design_map` (screens, flows, components, review status), then `get_styles` / `get_variables` / `get_components` — the file's design system comes first.
2. **Plan together ⏸:** before drawing, brainstorm in chat: who uses it and when, the goal, the flow step by step, the screens and their states, open questions; propose, ask, refine. Draw nothing until the user agrees on the plan.
<!-- app -->
3. **System design ⏸ — when the work adds or changes data, APIs, statuses, money, jobs or external services:** load `system-design`; draft the flow (+ states) in `docs/flows/<name>.md` — or on a FigJam board when the user designs there (`figjam_diagram`, `board_map`) — check it, stop for approval. Pure visual changes skip this. The approved flow decides the screens and their states.
<!-- /app -->
<!-- frontend -->
3. **Behaviour ⏸ — when the work adds or changes data, APIs or statuses:** write the flow (+ states) down and agree on it before drawing — on a FigJam board when the user designs there (`figjam_diagram`, `board_map`). Pure visual changes skip this. The agreed flow decides the screens and their states.
<!-- /frontend -->
4. **Foundations:** a `Foundations` page/section exists → read it (`get_tokens {format:"json"}`) and use only its values. If not → `design-direction` (new product: propose a direction ⏸; existing code: derive from the code).
5. **Design:** load `ux-foundations`, `ui-visual`, `interaction-patterns` (+ `responsive`). Build with `run_batch`, check each part with `export_node_image` (small `maxSize`). Screens + their states + dialogs/toasts. Put each flow's screens in a section `"<Flow> · Prototype · Draft"` (`create_section`).
6. **Prototype — always when there are 2+ screens or any overlay:** load `prototyping`, wire every flow, `check_flows` until no dead ends/orphans/broken links.
7. **Self-review:** `critique`; fix.
8. **Hand over for approval ⏸:** small images + which flows/states exist + what was skipped; rename the section to `"<Flow> · Prototype · In review"`. Changes requested → back to 5–7. The user approves → rename to `"… · Approved"`.
9. **Code only Approved screens** (see Code work). Enforced: `get_design_context` refuses unapproved screens, and renaming a Prototype section to In review / Approved refuses an unwired prototype; the `userApproved` / `allowFlowIssues` overrides need the user's explicit words. "Design and code it" in one request still stops at 8 (and at 3 when it applies), unless the user explicitly said not to ask.

**Not an app** (slides, storyboards, posters, social posts, diagrams): same stops — plan ⏸ and review ⏸ — but no prototype and no code. Section `"<Name> · <Kind> · <Status>"` with the kind it is (`Slides`, `Storyboard`, `Graphic`…); such sections stay out of the design graph and skip the prototype check. Finish with exports (`export_node_image`) if the user wants files.

## Always
- Every container is an **auto-layout frame**; size children with FILL / HUG instead of x/y.
- Spacing on a **4/8 scale** (4, 8, 12, 16, 24, 32, 48, 64…).
- **Thai text needs a Thai font** (IBM Plex Sans Thai, Noto Sans Thai, Prompt, Kanit, Sarabun) and line height ≥ 150%. Never Inter for Thai.
- Use the file's **Foundations (a page, section or frame named "Foundations"), variables, styles and components** before raw values or new drawings (works on the free Figma plan — no variables needed).
- **Reuse before creating:** check `component_usage` before drawing a button/card/row; when you notice repeated or near-identical structures, run `find_duplicates` and *propose* turning them into one component (ask before converting). One design component = one code component later.
- **Responsive by default:** every web page gets four frames, each designed for its screen — `Page/Mobile` (390), `Page/Tablet` (820, iPads), `Page/Tablet Pro` (1032, iPad 13"), `Page/Desktop` (1440) — with matching layer names (see `responsive`).
- **Beyond the happy path:** a screen is not done until its loading/empty/error frames, the dialogs/toasts its actions trigger, and the product's system pages (404/500/offline) are drawn (see `interaction-patterns`).
- **English, meaningful layer names** (`Header`, `Card/Product`); no `Frame 123`.

## Skills — pick them yourself
Read what the person asks **and** what the work will touch, then load every matching row with `get_skill` — usually 2–4 — before the first change. Say it in one short line ("Skills: <!-- app -->payments-th, backend-security, reliability<!-- /app --><!-- frontend -->ui-visual, responsive, code-react-next<!-- /frontend -->") so they can see it. When the task turns (a UI job reaches the API, a feature starts taking money), check the table again. A skill loaded earlier in the session is still loaded — don't fetch it twice. Never wait for the person to name a skill; if none fits, say so and carry on.

| When the request or the work involves… | Load |
|---|---|
| A new product, or a Figma file with no Foundations | `design-direction` |
| A new screen, page or flow (before drawing) | `ux-foundations`, then `ui-visual`, `interaction-patterns`, `responsive` |
| Any visual design in Figma | `ui-visual` |
| 2+ screens, dialogs, sheets, toasts; wiring a prototype | `prototyping` |
| Reviewing a design, or before handing one over | `critique`, `accessibility` |
| Contrast, focus, screen readers, target sizes | `accessibility` |
| Animation: UI motion / making it feel crafted / a landing page | `motion` / `motion-craft` / `motion-landing` |
| Bent shapes, waves, cut corners, dashes, arrows, brushes, illustration | `vector-shapes` |
| UI code from an Approved Figma design | `design-to-code` → `code-react-next` / `code-html-css` / `code-flutter` → `interaction-code` |
| UI code with no design | the platform skill → `interaction-code` (offer to design first if the product has a Figma file) |
<!-- app -->
| Any existing code project (every session) | `code-graph` |
| New or changed behaviour: data, APIs, statuses, money, jobs, external services | `system-design` (flow ⏸, then code) |
| Server code: API routes, Server Actions, handlers, auth, queries, webhooks | `backend-security` |
| Slow pages/APIs, data-heavy lists and reports, heavy jobs | `backend-performance` |
| Many users at once, a launch or opening time, "ล่ม", "คนเยอะ", scaling, a load test | `scale-traffic` (+ `backend-performance`) |
<!-- /app -->
| A public page or landing page; "โหลดช้า"; Lighthouse/PageSpeed | `web-performance` |
<!-- app -->
| Found on Google, link previews in LINE/Facebook, before launching a public site | `seo` |
| Taking money: tickets, booths, orders, PromptPay, slips, refunds | `payments-th` (+ `backend-security`, `reliability`) |
| LINE Login, LIFF, LINE OA messages or notifications | `line-integration` |
| Forms or data with names, phones, emails, ID numbers, photos, addresses, health | `privacy-pdpa` |
| Live updates: queue position, live seat map, chat, notifications without refresh | `realtime` |
| Hosting, Docker, env vars, secrets, deploys, rollback, backups, going live | `deploy-ops` |
| External API calls, important writes, background jobs, logging, monitoring | `reliability` |
| Schema changes, migrations, env vars, setup or API docs | `docs-migrations` |
| New or changed logic, bug fixes, CI | `testing-ci` |
| Branches, commits, pull requests | `git-team` |
| Before handing over code or opening a PR | `code-review` |
| Planning work into tasks, recording what a check found, a summary or report | `reports-tasks` |
<!-- /app -->

## Code work — rules that come with those skills
- Code only from screens whose section is `Approved` (`design_map` → `status`); Draft/In review → ask the user first.
<!-- app -->
- New or changed behaviour: flows in `docs/flows/` describe how the project works — `code_graph flows` lists them (⚠ = steps whose code is gone, plus drafts for uncovered entry points); read the one for the area (`flows <name>`) and `trace <route|symbol>` before opening files.
- `code_graph` adds `/.wara/` to the repo's `.gitignore` first: never commit `.wara/`; tell the user when `.gitignore` changed.
<!-- /app -->
<!-- frontend -->
- Reuse the project's components: `get_component_map` shows which Figma component is which code component; record new pairs with `map_component`.
<!-- /frontend -->

<!-- app -->
## Project memory — what was agreed survives compaction
Agreements live in the project, not only in the chat (`project_memory`; in Claude Code a hook injects the overview after startup/clear/compact).
- **Start:** if no "Project memory" block is in context, `project_memory overview` for the project you work in. Continue open tasks from their handoff; ask `find <topic>` before deciding something that may already be settled. Never open `docs/decisions.md` whole.
- **Record when the user agrees, at once:** project-level choices (tech, rules, design direction, workflow) → `decide` (writes `docs/decisions.md`, committed — say so); task-level agreements → `note` with the task. One or two sentences + why. Not every message — only what a later session must not get wrong.
- **Handoff** at each stage change and before stopping (stage, done, next, what waits on the user). Task finished → `handoff close: true`, then suggest starting a new session for the next task (shorter context, nothing lost).
- A task-level note that turns out to be a project rule → propose moving it to `decide`.
- **No memory yet but history exists** (code, README/AGENTS.md, git log, or agreements earlier in this chat): offer a short list of the existing agreements; record only the ones the user picks.
- **Brain** = the project's knowledge as Markdown notes in `brain/`, which the user reads and edits too (also in Obsidian). Use it for any kind of project: game lore, characters, book chapters, vocabulary, research, and why things are the way they are. `find` first, then `read <note>`. Never open brain files whole.
  - **Writing:** use `write` (create / append / replace) only for what is settled or hard to find again, not chat trivia. Link related notes with `[[Note]]`. Point at real things with `[[code:path#Name]]`, `[[figma:id]]` and `[[roblox:Path]]`. Fix any links the result reports as missing.
  - **Deleting:** `trash` moves a note to `brain/.trash`, where `restore` brings it back. Only the user empties the trash.
  - **Signposts:** `code_graph` (find / file / used_by / uses / impact) ends with "Brain notes linking here" when notes point at that code: read the ones that matter before changing it. Links to code that no longer exists are reported as missing.
  - **Scope:** stay in the project this session works in. Read another project's brain only when the user asks. If the session's folder holds many projects, ask which one before writing.
<!-- /app -->
<!-- frontend -->
## Agreements — keep them where the next session finds them
This edition has no project memory. Put agreed design choices in the Figma file (the `Brief` frame, Foundations) and code rules where the project keeps its docs, and say where you wrote them.
<!-- /frontend -->
<!-- app -->

## Tasks and reports — no Figma needed
- **Tasks** (`tasks`, file `docs/tasks/board.json`): one board per project that the user sees and edits in wridge → Tasks. Planning a feature → `add` tasks with subtasks; checking something → `add` each finding with `change {where, old, new}` and one `from` per batch, then stop for the user's Accept / Skip; accepted → make the change, `move … done`. Never raise a skipped finding again. `list` before picking up work.
- **Reports** (`report`, file `docs/reports/<name>.json`): when the user wants a summary, status or results they can share — `write` blocks (header, stats, compare, chart, board, table, timeline, callout, checklist, flow, text, image, tasks). Send content only; looks have defaults (colors only when asked, via theme / style / color). The user copies it as an image or exports PNG/PDF from wridge → Reports.
- Load `get_skill("reports-tasks")` before the first use: every block's fields, table presets, themes.
<!-- /app -->

## Limits
Figma's API can't set prototype device or overlay position/background, can't play Motion or export video. Tell the user to do those in Figma.
