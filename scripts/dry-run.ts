// End-to-end publishing rehearsal with the fictional sample product: the agents
// draft a post, you (simulated) approve it, and the publisher builds the starter
// site and commits it into a throwaway repository. Nothing is pushed anywhere.
//   npm run dry-run        (run ./setup.sh first; it installs the starter site)
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "../src/app.ts";
import { loadConfig, resolvePath } from "../src/core/config.ts";
import { ManualClock } from "../src/core/util.ts";
import { spec } from "../src/pipeline/specs.ts";
import { rehearsalRelease } from "../src/setup/rehearsal.ts";
import { Worker } from "../src/worker/worker.ts";
import { generateOwnerKey, signApproval } from "../src/workflow/approvals.ts";

const root = resolvePath("data/dry-run");
rmSync(root, { recursive: true, force: true });
const { release, repo } = rehearsalRelease(root);

const owner = generateOwnerKey();
const base = loadConfig("config/config.fixture.json");
const config = { ...base, dataDir: join(root, "agents"), approvers: [{ id: "demo-owner", publicKeyPem: owner.publicKeyPem, simulated: true }], release };
const app = await createApp(config, { clock: new ManualClock("2026-11-30T12:00:00Z") });
try {
  const worker = new Worker(app, "dry-run");
  const drain = async () => { for (let j; (j = await worker.runOne()); ) console.log(`  ${j.role.padEnd(15)}${j.type.padEnd(19)}${j.state}${j.lastError && j.state !== "completed" ? `  ${j.lastError}` : ""}`); };
  app.jobs.enqueue(spec(config, "research_brief", { objective: "Research the topic plant care reminders", inputs: { topic: "Plant care reminders" }, dedupKey: "dry-run:research" }), "dry-run");
  await drain();
  const draft = app.jobs.list({ type: "draft_page", state: "awaiting_approval" })[0];
  if (!draft) throw new Error("no draft reached approval; see the lines above");
  app.approvals.record(signApproval(app.approvals.draft(draft.id, "demo-owner", draft.currentRevision!, "approve"), owner.privateKeyPem));
  console.log("  SIMULATED OWNER APPROVAL");
  await drain();
  const state = app.jobs.get(draft.id).state;
  if (state !== "verified") throw new Error(`the post ended ${state}: ${JSON.stringify(app.db.get("SELECT checks FROM releases WHERE job_id = ?", draft.id))}`);
  const path = draft.targetUrls[0]!;
  if (!readFileSync(join(repo, path, "index.html"), "utf8").includes(draft.currentRevision!)) throw new Error("the built page does not carry the approved revision");
  const commit = execFileSync("git", ["-C", repo, "log", "-1", "--format=%h %s"], { encoding: "utf8" }).trim();
  console.log(`\nResult: PASS. Committed ${commit}\nPage:   ${join(repo, path, "index.html")}\nSite:   npx serve "${repo}"  (or open the file)\nNothing was pushed; push is off.`);
} finally { app.close(); }
