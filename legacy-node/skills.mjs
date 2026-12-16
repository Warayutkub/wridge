// Skills are markdown files in /skills with a small front matter:
//   ---
//   name: ui-visual
//   description: When to load it (one line — shown to the AI in the skill list).
//   area: design | code | both (optional — design sessions list design skills, code sessions code skills)
//   ---
// They are read on every request, so adding or editing a file needs no restart.
//
// Editions: the wridge app and the npm package `@warayut/wridge` share these files (and AI_GUIDE.md).
// Text only one edition should see sits between markers — on their own lines, or inside a line:
//   <!-- app -->code_graph find<!-- /app --><!-- frontend -->search the project<!-- /frontend -->
// editionText keeps the blocks of the given edition (without the markers) and drops the others.
// server/app/src/skills.rs does the same; both are tested on test/editions-cases.json.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const EDITIONS = ["app", "frontend"];
const LINE_BLOCK = /^[ \t]*<!-- (app|frontend) -->[ \t]*\r?\n([\s\S]*?)^[ \t]*<!-- \/\1 -->[ \t]*(?:\r?\n|$)/gm;
const INLINE_BLOCK = /<!-- (app|frontend) -->([\s\S]*?)<!-- \/\1 -->/g;

export function editionText(text, edition = "app") {
  const keep = (_, which, body) => (which === edition ? body : "");
  return text.replace(LINE_BLOCK, keep).replace(INLINE_BLOCK, keep);
}

function parse(text, file) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  const meta = {};
  if (match) {
    for (const line of match[1].split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return {
    name: meta.name || file.replace(/\.md$/, ""),
    description: meta.description || "",
    area: meta.area || "", // design | code | both — which sessions list it
    body: match ? text.slice(match[0].length).trim() : text.trim(),
    file,
    tokens: estimateTokens(text),
  };
}

// Rough token count for display (~4 characters per token for Latin text, ~1.5 for Thai and symbols),
// rounded to tens — close enough to compare skills, not a billing number.
export function estimateTokens(text) {
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return Math.max(10, Math.round((ascii / 4 + other / 1.5) / 10) * 10);
}

export function loadSkills(dir, edition = "app") {
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  } catch {
    return [];
  }
  return files.map((f) => parse(editionText(readFileSync(join(dir, f), "utf8"), edition), f)).sort((a, b) => a.name.localeCompare(b.name));
}

export function skillIndex(skills) {
  return skills.map((s) => `- \`${s.name}\`: ${s.description}`).join("\n");
}
