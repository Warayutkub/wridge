// install.mjs: the Figma plugin's one place on this computer (WRIDGE_HOME stands in for ~/.wridge).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

const HOME = mkdtempSync(join(tmpdir(), "wridge-home-"));
process.env.WRIDGE_HOME = HOME;
const { compareVersions, copyPlugin, ensurePlugin, installedPluginVersion, pluginDir } = await import("../install.mjs");
const ROOT = fileURLToPath(new URL("../..", import.meta.url)); // the repo: figma-plugin/ is here
after(() => rmSync(HOME, { recursive: true, force: true }));

test("versions compare by number", () => {
  assert.equal(compareVersions("1.12.0", "1.11.9"), 1);
  assert.equal(compareVersions("1.9.0", "1.10.0"), -1);
  assert.equal(compareVersions("1.12.0", "1.12.0"), 0);
  assert.equal(compareVersions("1.12.0-beta", "1.12.0"), 0);
  assert.equal(compareVersions("2", "1.99.99"), 1);
});

test("the plugin copy: written when missing or older, never older over newer", () => {
  assert.equal(pluginDir(), join(HOME, "figma-plugin"));
  assert.equal(installedPluginVersion(), null);
  assert.equal(ensurePlugin(ROOT, "1.12.0"), "copied");
  for (const f of ["manifest.json", "code.js", "ui.html"]) assert.ok(existsSync(join(pluginDir(), f)), f);
  assert.equal(installedPluginVersion(), "1.12.0");
  assert.equal(ensurePlugin(ROOT, "1.12.0"), "current");
  assert.equal(ensurePlugin(ROOT, "1.11.0"), "current", "a project pinned to an older wridge leaves the newer plugin");
  assert.equal(installedPluginVersion(), "1.12.0");
  assert.equal(ensurePlugin(ROOT, "1.13.0"), "copied");
  assert.equal(installedPluginVersion(), "1.13.0");

  // a copy made before 1.12 has no version mark: replaced
  rmSync(join(pluginDir(), "wridge-version.json"));
  assert.equal(installedPluginVersion(), null);
  assert.equal(ensurePlugin(ROOT, "1.12.0"), "copied");
  // a missing file counts as no copy
  rmSync(join(pluginDir(), "ui.html"));
  assert.equal(ensurePlugin(ROOT, "1.12.0"), "copied");
  assert.equal(readFileSync(join(pluginDir(), "ui.html"), "utf8"), readFileSync(join(ROOT, "figma-plugin", "ui.html"), "utf8"));
});

test("the plugin command always copies, and says where", () => {
  writeFileSync(join(pluginDir(), "wridge-version.json"), JSON.stringify({ version: "9.0.0" }));
  assert.equal(copyPlugin(ROOT, "1.12.0"), join(pluginDir(), "manifest.json"));
  assert.equal(installedPluginVersion(), "1.12.0");
  assert.throws(() => copyPlugin(join(HOME, "nowhere"), "1.12.0"), /plugin files are missing/);
});
