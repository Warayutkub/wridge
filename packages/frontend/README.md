# wridge (npm)

**Figma for AI.** Lets any AI app that runs MCP servers (Claude Code, Cursor, VS Code, Codex, Antigravity and the rest) read and build your Figma designs, then turn approved screens into frontend code. It comes with 18 design and frontend skills.

Works on Windows, macOS and Linux (Node.js 20 or newer). This is the npm edition of [wridge](https://github.com/Warayutkub/wridge). The full wridge app (Windows) adds a code graph, project memory, tasks and reports.

## What you get
- **Figma tools:** read files (`design_map`, `get_node`, `get_design_context`), build and edit frames, text, components, variables and prototypes, motion, FigJam diagrams, and export images and assets.
- **Code from designs:** `get_tokens` (Tailwind, CSS, Dart) and `get_design_context`, plus `map_component` to pair Figma components with your code components.
- **18 skills** the AI loads by itself:
  - Design: critique, design-direction, interaction-patterns, prototyping, responsive, ui-visual, ux-foundations, vector-shapes
  - Accessibility and motion: accessibility, motion, motion-craft, motion-landing
  - Code: design-to-code, code-react-next, code-html-css, code-flutter, interaction-code, web-performance
- **Dashboard** at `http://localhost:3156`: whether Figma is connected, which file is open, the latest AI commands, and a pause button.

## Setup

### 1. Add it to your AI apps
Pick one way.

**For you, on this computer** (every folder)
```
npm install -g @warayut/wridge
wridge setup
```
`wridge setup` opens a page on your computer with an **Add** button for each AI app it finds: Claude Code, Claude Desktop, Cursor, VS Code, Codex, Antigravity, Gemini CLI, GitHub Copilot CLI, Windsurf (Devin Desktop), Kiro and LM Studio. It changes only the `wridge` entry in that app's settings file, and keeps a copy of the file the first time (`<file>.wridge-backup`). For any other MCP app, the page shows the values to type in, the JSON to paste, and a message you can give the AI in that app so it adds wridge itself.

**For a project** (a team that shares it through git)
```
npx @warayut/wridge init
```
Run it in the project folder (it needs a `package.json`). It adds wridge as a devDependency at one exact version and writes the project's MCP files: `.mcp.json` (Claude Code, also read by GitHub Copilot CLI), `.cursor/mcp.json` and `.vscode/mcp.json`. It asks which apps; `--claude --cursor --vscode` choose them up front. Commit the files it lists. Teammates run `npm install`, and the AI app finds wridge when it opens the folder (Claude Code asks once whether to use the project's servers). For other apps, add a server named `wridge` with command `node` and args `node_modules/@warayut/wridge/bin.mjs` in the app's project MCP settings.

**By hand** (any MCP app, without installing first)
```json
{
  "mcpServers": {
    "wridge": { "command": "npx", "args": ["-y", "@warayut/wridge"] }
  }
}
```
On Windows, use `"command": "cmd", "args": ["/c", "npx", "-y", "@warayut/wridge"]`.

### 2. Add the Figma plugin (once per computer)
`wridge setup` and `wridge init` put the plugin in `~/.wridge/figma-plugin`, and the page shows the exact path. (`npx @warayut/wridge plugin` does the same on its own.) Then, in the **Figma desktop app**:
1. Open a design file.
2. Go to Plugins → Development → **Import plugin from manifest…**
3. Choose `~/.wridge/figma-plugin/manifest.json`.

You do this once per computer, whichever way you installed wridge and however many projects use it. When wridge updates, it updates this copy too; reopen the plugin in Figma to use the new one.

Figma in a web browser can't import plugins, so use the desktop app (Windows or macOS).

### 3. Pair it (once)
The first time the plugin connects, it asks for a 6-digit code. Your AI gives you the code when it first tries Figma, or press **Show the code** in the plugin window to open the dashboard (http://localhost:3156) that shows it. Type it in the plugin window and press **Pair**. The plugin remembers this computer, so you won't be asked again, also in other files.

Pairing stops a website from talking to wridge pretending to be the plugin. If you type a wrong code five times, pairing waits a minute (longer each time) before it shows a new code.

### 4. Use it
1. Open your design file and run **Plugins → Development → wridge**. Keep its window open while the AI works.
2. Ask your AI, for example: *"Look at my Figma file and design a settings page"* or *"Build the Approved checkout screens in React"*.

The AI checks which Figma file is open before it changes anything, and builds new things next to your existing work.

## Several AI apps at once
Every AI app starts its own copy of wridge (npm). The first one holds the plugin connection (port 3155) and the dashboard (port 3156), and the others send their commands through it. If you close that app, the next one takes over, and the plugin reconnects by itself. If the wridge desktop app is running, everything goes through the app.

## Commands
Installed with `npm install -g @warayut/wridge`, type `wridge <command>`; otherwise `npx @warayut/wridge <command>`.

| Command | What it does |
|---|---|
| `setup` | Open the page that adds wridge to your AI apps, for this computer |
| `init` | Add wridge to the project in this folder (`--claude --cursor --vscode`, `--no-install`) |
| `plugin` | Copy the Figma plugin and show how to add it |
| `open` | Open the dashboard |
| `status` | Show whether wridge is running and Figma is connected |
| `update` | Get the newest wridge (when installed with `npm install -g`) |
| `mcp` | The MCP server your AI app runs (also what runs with no command) |

**Options**
- `--profile=core|design|all`: which tools are listed to the AI (default `core`). Every other tool stays callable through `call_tool` and `run_batch`.
- `WARA_PORT` / `WARA_HTTP_PORT`: the plugin and dashboard ports (default 3155 / 3156).

## Troubleshooting
- **"Figma plugin is not connected":** run Plugins → Development → wridge in the Figma desktop app and keep its window open.
- **The plugin asks for a code:** see [Pair it](#3-pair-it-once). Press **Show the code** in the plugin window. A plugin window without a code box is an old copy: run `npx @warayut/wridge plugin` again and reopen it.
- **Claude Code doesn't list wridge in a project:** it asks once before it uses a project's servers. Run `claude mcp reset-project-choices` in the project folder to be asked again.
- **The plugin says "Not running":** wridge starts when your AI app starts. Open the AI app, or restart it after adding wridge.
- **"ports 3155 and 3156 are used by another program":** close that program, or set `WARA_PORT` / `WARA_HTTP_PORT` (the plugin always uses 3155).
- **Get the latest version:** `wridge update` (installed globally), `npm install -D -E @warayut/wridge@latest` (in a project), or `npx -y @warayut/wridge@latest`. Then restart your AI app.

## Privacy
Everything runs on your computer. wridge listens only on `127.0.0.1`, refuses requests from other websites, works only with a plugin window you paired, and sends nothing to any server. Your designs go only between Figma and your AI app. The pairing keeps only a fingerprint (SHA-256) of each plugin's key, in `~/.wridge/plugin-pairing.json`.

## License
Free to install and use. You may not modify or redistribute it. See [LICENSE](LICENSE).
