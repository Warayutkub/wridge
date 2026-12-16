// Installing wridge from npm (D-10): the Figma plugin's one place on this computer, and (further down) the
// config files that add wridge to AI apps — for this computer (`wridge setup`) or for a project (`wridge init`).
// Nothing here runs unless a command asks for it; the MCP server only calls ensurePlugin().
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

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
