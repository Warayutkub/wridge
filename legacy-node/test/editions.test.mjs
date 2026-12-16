// The npm edition ("frontend"): its skills and guide must not send the AI to tools, skills or app
// screens that edition doesn't have. Mark app-only text with <!-- app -->…<!-- /app --> (and give the
// frontend its own wording in <!-- frontend -->…<!-- /frontend --> where needed).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { FRONTEND_SKILLS } from "../editions.mjs";
import { editionText, loadSkills } from "../skills.mjs";
import * as appTools from "../tools-app.mjs";
import { defineTools } from "../tools.mjs";

const ROOT = new URL("../../", import.meta.url);
const SKILLS_DIR = fileURLToPath(new URL("skills/", ROOT));
const send = async () => ({});
const frontendTools = new Set(defineTools(send).map((t) => t.name));
const APP_TOOLS = defineTools(send, appTools).map((t) => t.name).filter((n) => !frontendTools.has(n));
const ALL_SKILLS = loadSkills(SKILLS_DIR).map((s) => s.name);
const OTHER_SKILLS = ALL_SKILLS.filter((n) => !FRONTEND_SKILLS.includes(n));
// Things only the desktop app has.
const APP_PHRASES = [/\btray\b/i, /Start server/, /wridge → /, /\bcliPath\b/, /wridge\.exe/, /%LOCALAPPDATA%/, /\bwara-client\b/];

// code_graph, backend-security: the name anywhere. Plain words (tasks, report, seo): only as `name` or "name".
const mention = (name) => (/[_-]/.test(name) ? new RegExp(`\\b${name}\\b`) : new RegExp(`[\`"']${name}\\b`));

/** Lines of text that point at something the frontend edition lacks. */
export function problems(text) {
  const out = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const hits = [
      ...APP_TOOLS.filter((n) => mention(n).test(line)),
      ...OTHER_SKILLS.filter((n) => mention(n).test(line)),
      ...APP_PHRASES.filter((re) => re.test(line)).map(String),
    ];
    if (hits.length) out.push(`${i + 1}: [${hits.join(", ")}] ${line.trim().slice(0, 140)}`);
  });
  return out;
}

test("every frontend skill exists", () => {
  assert.deepEqual(FRONTEND_SKILLS.filter((n) => !ALL_SKILLS.includes(n)), []);
});

test("the app-only tools are the ones tools-app.mjs adds", () => {
  assert.deepEqual(APP_TOOLS, ["code_graph", "code_graph_update", "code_graph_note", "code_design_sync", "project_knowledge", "tasks", "report", "load_test", "project_memory"]);
});

for (const skill of loadSkills(SKILLS_DIR, "frontend").filter((s) => FRONTEND_SKILLS.includes(s.name))) {
  test(`frontend skill ${skill.name} only points at what the frontend edition has`, () => {
    assert.deepEqual(problems(`${skill.description}\n${skill.body}`), []);
  });
}

test("the frontend AI guide only points at what the frontend edition has", () => {
  assert.deepEqual(problems(editionText(readFileSync(new URL("AI_GUIDE.md", ROOT), "utf8"), "frontend")), []);
});
