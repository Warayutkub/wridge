# wridge (npm)

**Figma for AI.** Lets Claude Code, Cursor, VS Code and other MCP apps read and build your Figma designs, then turn approved screens into frontend code. It comes with 18 design and frontend skills.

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

### 1. Add it to your AI app
**Claude Code**
```
claude mcp add wridge -- npx -y @warayut/wridge
```

**Cursor** (`~/.cursor/mcp.json`), **VS Code** (`.vscode/mcp.json`, key `servers`), **Claude Desktop** (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "wridge": { "command": "npx", "args": ["-y", "@warayut/wridge"] }
  }
}
```
On Windows, if your app can't start `npx`, use `"command": "cmd", "args": ["/c", "npx", "-y", "@warayut/wridge"]`.

### 2. Add the Figma plugin (once)
```
npx @warayut/wridge plugin
```
This copies the plugin to `~/.wridge/figma-plugin`. Then, in the **Figma desktop app**:
1. Open a design file.
2. Go to Plugins → Development → **Import plugin from manifest…**
3. Choose `~/.wridge/figma-plugin/manifest.json`.

Figma in a web browser can't import plugins, so use the desktop app (Windows or macOS).

### 3. Pair it (once)
The first time the plugin connects, it asks for a 6-digit code. Your AI gives you the code when it first tries Figma, and the dashboard (http://localhost:3156) shows it too. Type it in the plugin window and press **Pair**. The plugin remembers this computer, so you won't be asked again, also in other files.

Pairing stops a website from talking to wridge pretending to be the plugin. If you type a wrong code five times, pairing waits a minute (longer each time) before it shows a new code.

### 4. Use it
1. Open your design file and run **Plugins → Development → wridge**. Keep its window open while the AI works.
2. Ask your AI, for example: *"Look at my Figma file and design a settings page"* or *"Build the Approved checkout screens in React"*.

The AI checks which Figma file is open before it changes anything, and builds new things next to your existing work.

## Several AI apps at once
Every AI app starts its own copy of wridge (npm). The first one holds the plugin connection (port 3155) and the dashboard (port 3156), and the others send their commands through it. If you close that app, the next one takes over, and the plugin reconnects by itself. If the wridge desktop app is running, everything goes through the app.

## Commands
| Command | What it does |
|---|---|
| `npx -y @warayut/wridge` | The MCP server (your AI app runs this) |
| `npx @warayut/wridge plugin` | Copy the Figma plugin and show how to add it |
| `npx @warayut/wridge open` | Open the dashboard |
| `npx @warayut/wridge status` | Show whether wridge is running and Figma is connected |

Installed with `npm install -g @warayut/wridge`, the command is just `wridge` (`wridge plugin`, `wridge status`).

**Options**
- `--profile=core|design|all`: which tools are listed to the AI (default `core`). Every other tool stays callable through `call_tool` and `run_batch`.
- `WARA_PORT` / `WARA_HTTP_PORT`: the plugin and dashboard ports (default 3155 / 3156).

## Troubleshooting
- **"Figma plugin is not connected":** run Plugins → Development → wridge in the Figma desktop app and keep its window open.
- **The plugin asks for a code:** see [Pair it](#3-pair-it-once). The code is on http://localhost:3156 while the plugin waits. A plugin window without a code box is an old copy: run `npx @warayut/wridge plugin` again and reopen it.
- **The plugin says "Not running":** wridge starts when your AI app starts. Open the AI app, or restart it after adding wridge.
- **"ports 3155 and 3156 are used by another program":** close that program, or set `WARA_PORT` / `WARA_HTTP_PORT` (the plugin always uses 3155).
- **Get the latest version:** `npx -y @warayut/wridge@latest`, then restart your AI app.

## Privacy
Everything runs on your computer. wridge listens only on `127.0.0.1`, refuses requests from other websites, works only with a plugin window you paired, and sends nothing to any server. Your designs go only between Figma and your AI app. The pairing keeps only a fingerprint (SHA-256) of each plugin's key, in `~/.wridge/plugin-pairing.json`.

## License
Free to install and use. You may not modify or redistribute it. See [LICENSE](LICENSE).
