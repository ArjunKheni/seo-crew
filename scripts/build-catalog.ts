// Builds skills/catalog.json from skills/catalog.source.txt.  --check fails if they differ.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT_ROOT } from "../src/core/config.ts";

const STATUS = { A: "automated", M: "model_assisted", E: "manual_evidence", F: "future_connector" } as const;
const lines = readFileSync(join(PROJECT_ROOT, "skills/catalog.source.txt"), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
const skills = lines.map((line, i) => {
  const parts = line.split("|").map((s) => s.trim());
  if (parts.length !== 6 || parts.some((p) => !p)) throw new Error(`catalog line ${i + 1} is malformed: ${line}`);
  const [name, owners, inputs, output, verification, status] = parts as [string, string, string, string, string, keyof typeof STATUS];
  if (!STATUS[status]) throw new Error(`catalog line ${i + 1}: unknown status ${status}`);
  const [owner, ...collaborators] = owners.split("+");
  return { id: String(i + 1).padStart(3, "0"), name, owner, collaborators, inputs: inputs.split(";").map((s) => s.trim()), output, verification, status: STATUS[status] };
});
const json = `{\n "skills": [\n${skills.map((s) => "  " + JSON.stringify(s)).join(",\n")}\n ]\n}\n`;
const file = join(PROJECT_ROOT, "skills/catalog.json");
const docFile = join(PROJECT_ROOT, "docs/skills.md");
const MEANING = { automated: "Done by code in this repository", model_assisted: "Needs a live model. Not exercised live yet", manual_evidence: "Needs a person to gather or confirm evidence", future_connector: "Not built" };
const keys = Object.values(STATUS);
const doc = `# Skill catalog

${skills.length} capabilities. **Being listed does not mean it works**: check the status. This file is generated from \`skills/catalog.source.txt\` by \`npm run catalog\`.

| Status | Count | Meaning |
|---|---|---|
${keys.map((k) => `| ${k} | ${skills.filter((s) => s.status === k).length} | ${MEANING[k]} |`).join("\n")}

| ID | Skill | Owner | Status | Output | Verified by |
|---|---|---|---|---|---|
${skills.map((s) => `| ${s.id} | ${s.name} | ${[s.owner, ...s.collaborators].join(", ")} | ${s.status} | ${s.output} | ${s.verification} |`).join("\n")}
`;
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== json) { console.error("skills/catalog.json is out of date: run npm run catalog"); process.exit(1); }
  if (skills.length !== 200 || new Set(skills.map((s) => s.id)).size !== 200) { console.error(`expected 200 unique skills, found ${skills.length}`); process.exit(1); }
  if (readFileSync(docFile, "utf8") !== doc) { console.error("docs/skills.md is out of date: run npm run catalog"); process.exit(1); }
  console.log("catalog: 200 unique skill ids, in sync");
} else { writeFileSync(file, json); writeFileSync(docFile, doc); console.log(`wrote ${skills.length} skills`); }
