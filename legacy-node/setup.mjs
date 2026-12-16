// `wridge setup`: a page on this computer with a button per AI app that adds wridge to it for the whole
// computer, and where the Figma plugin is. The page talks to a small server that lives only while it is
// open: 127.0.0.1 on a random port, a secret in the page's address that every change must carry, and the
// usual Host and Origin checks, so no other web page or program on the network can change a config file.
import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { addToApp, aiApps, appState, genericSetup, installKind, installedPluginVersion, pluginDir, removeFromApp, snippetFor, userCommand } from "./install.mjs";

const FILES = {
  "/": ["setup.html", "text/html"],
  "/ui.css": ["ui.css", "text/css"],
  "/fonts.css": ["fonts.css", "text/css"],
  "/ui.js": ["ui.js", "text/javascript"],
};

// the mascot stickers, the "done" animation and its player (packed: web/vendor; in the repo: lottie-web)
const ASSETS = [
  [/^\/fonts\/([a-z0-9-]+)\.woff2$/, "fonts", "woff2", "font/woff2"],
  [/^\/stickers\/([a-z0-9-]+)\.png$/, "stickers", "png", "image/png"],
  [/^\/lottie\/([a-z0-9-]+)\.json$/, "lottie", "json", "application/json; charset=utf-8"],
];
const LOTTIE = "lottie-web/build/player/lottie.min.js";

/** Opens a folder in Explorer / Finder / the file manager. */
function openFolder(dir) {
  const [cmd, args] = process.platform === "win32" ? ["explorer.exe", [dir]] : process.platform === "darwin" ? ["open", [dir]] : ["xdg-open", [dir]];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => {}).unref();
  } catch { /* no file manager here */ }
}

/**
 * Starts the setup page's server. Resolves { url, port, done, close }: `done` resolves with why it ended
 * ("done" from the page's Done button, "idle" after `idleMs` without a request, "closed").
 * `openPage(url)` opens it in the browser (omit it in tests).
 */
export async function startSetup({ root, version, bin, openPage, idleMs = 30 * 60_000, port = 0, onOpenFolder = openFolder }) {
  const web = join(root, "web");
  const secret = randomBytes(18).toString("base64url");
  const command = userCommand({ bin });
  let finish;
  const done = new Promise((r) => (finish = r));

  const state = () => ({
    version,
    kind: installKind(bin),
    command: [command.command, ...command.args].join(" "),
    apps: aiApps().map((app) => ({ id: app.id, name: app.name, file: app.file, found: app.found, ...appState(app, command), snippet: snippetFor(app, command) })),
    generic: genericSetup(command), // any other app that runs MCP servers
    plugin: { dir: pluginDir(), manifest: join(pluginDir(), "manifest.json"), version: installedPluginVersion(), ready: existsSync(join(pluginDir(), "manifest.json")) },
  });

  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const hasSecret = (req) => {
    const given = Buffer.from(String(req.headers["x-wridge-setup"] ?? ""));
    const want = Buffer.from(secret);
    return given.length === want.length && timingSafeEqual(given, want);
  };
  async function readJson(req) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      if ((size += c.length) > 10_000) throw new Error("Request body too large");
      chunks.push(c);
    }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  }

  let timer;
  const stop = (why) => {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections?.();
    finish(why);
  };
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop("idle"), idleMs);
    timer.unref?.();
  };

  const server = createServer(async (req, res) => {
    touch();
    const here = server.address().port;
    // Host blocks DNS rebinding; Origin blocks other web pages (they can't add the secret header either)
    if (![`127.0.0.1:${here}`, `localhost:${here}`].includes(req.headers.host ?? "")) return json(res, 403, { error: "forbidden host" });
    const origin = req.headers.origin;
    if (origin && ![`http://127.0.0.1:${here}`, `http://localhost:${here}`].includes(origin)) return json(res, 403, { error: "forbidden origin" });
    const { pathname } = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (req.method === "GET" && FILES[pathname]) {
        const [file, type] = FILES[pathname];
        res.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
        return res.end(readFileSync(join(web, file), "utf8"));
      }
      for (const [re, dir, ext, type] of ASSETS) {
        const name = req.method === "GET" && re.exec(pathname)?.[1];
        if (!name) continue;
        const file = join(web, dir, `${name}.${ext}`);
        if (!existsSync(file)) return json(res, 404, { error: "not found" });
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=86400" });
        return res.end(readFileSync(file));
      }
      if (req.method === "GET" && pathname === "/vendor/lottie.min.js") {
        const packed = join(web, "vendor", "lottie.min.js");
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "max-age=86400" });
        return res.end(readFileSync(existsSync(packed) ? packed : createRequire(import.meta.url).resolve(LOTTIE)));
      }
      if (!pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });
      if (!hasSecret(req)) return json(res, 403, { error: "This page's address is out of date. Run wridge setup again." });
      switch (`${req.method} ${pathname}`) {
        case "GET /api/state":
          return json(res, 200, state());
        case "POST /api/app": {
          const { id, action } = await readJson(req);
          const app = aiApps().find((a) => a.id === id);
          if (!app || !["add", "remove"].includes(action)) return json(res, 400, { error: "unknown app or action" });
          try {
            if (action === "add") addToApp(app, command);
            else removeFromApp(app);
          } catch (err) {
            return json(res, 409, { error: err.message, state: state() });
          }
          return json(res, 200, state());
        }
        case "POST /api/plugin/open":
          onOpenFolder(pluginDir());
          return json(res, 200, { ok: true });
        case "POST /api/done":
          json(res, 200, { ok: true });
          return setTimeout(() => stop("done"), 50);
        default:
          return json(res, 404, { error: "not found" });
      }
    } catch (err) {
      return json(res, 500, { error: err.message });
    }
  });

  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", ok);
  });
  touch();
  const url = `http://127.0.0.1:${server.address().port}/?t=${secret}`;
  openPage?.(url);
  return { url, port: server.address().port, secret, done, close: () => stop("closed") };
}
