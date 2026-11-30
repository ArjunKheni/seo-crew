// Autopilot limits and holds, and the website post writer.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { autopilotTick } from "../src/autopilot/autopilot.ts";
import { loadConfig } from "../src/core/config.ts";
import { HOUR } from "../src/core/util.ts";
import { addRelated, plain, slugOf } from "../src/release/website.ts";
import { runCommand } from "../src/status/commands.ts";
import { count, makeApp, owner, tempDir, testConfig, toAwaitingApproval } from "./helpers.ts";

function config(patch: Record<string, unknown> = {}) {
  const dir = tempDir();
  writeFileSync(join(dir, "key.pem"), owner.privateKeyPem);
  writeFileSync(join(dir, "topics.txt"), "# comment\nOne topic\nTwo topic\n");
  return testConfig((c) => { c.dashboard!.approverId = "test-owner"; c.dashboard!.keyFile = join(dir, "key.pem"); c.autopilot = { enabled: true, perDay: 5, minWords: 50, maxBlocksPerDay: 3, topicsFile: join(dir, "topics.txt"), approverId: "test-owner", keyFile: join(dir, "key.pem"), ...patch }; });
}

test("autopilot approves a passed draft once and feeds topics without repeats", async () => {
  const rig = await makeApp({ config: config() });
  const c = await toAwaitingApproval(rig);
  assert.deepEqual(autopilotTick(rig.app).published, [c.id]);
  assert.equal(rig.app.jobs.get(c.id).state, "approved");
  const again = autopilotTick(rig.app);
  assert.deepEqual([again.published, again.started], [[], []]);
  assert.equal(count(rig.app, "jobs", "dedup_key LIKE '%:autopilot:%'"), 2);
});

test("short drafts, critical incidents, pause and off all hold publishing", async () => {
  const rig = await makeApp({ config: config({ minWords: 5000 }) });
  const c = await toAwaitingApproval(rig);
  assert.equal(autopilotTick(rig.app).published.length, 0);
  rig.app.config.autopilot!.minWords = 50;
  rig.app.wf.incident("x", "post_release_failure", "critical", "broken");
  assert.match(autopilotTick(rig.app).held!, /critical incident/);
  rig.app.wf.resolveIncident("x");
  rig.app.db.setSetting("paused", "1");
  assert.match(autopilotTick(rig.app).held!, /paused/);
  rig.app.db.setSetting("paused", "0");
  rig.app.config.autopilot!.enabled = false;
  assert.match(autopilotTick(rig.app).held!, /off/);
  assert.equal(rig.app.jobs.get(c.id).state, "awaiting_approval");
});

test("the daily number is spread over the day and capped", async () => {
  const rig = await makeApp({ config: config({ perDay: 1 }) });
  const c = await toAwaitingApproval(rig);
  rig.app.db.run("INSERT INTO approvals VALUES ('a1', ?, 'r', 'test-owner', 'approve', '{}', 's', 1, ?, ?, 'n1', 0)", c.id, rig.clock.now(), rig.clock.now() + HOUR);
  assert.equal(autopilotTick(rig.app).published.length, 0);
});

test("a publish request is refused for a revision the owner did not see", async () => {
  const rig = await makeApp({ config: config() });
  const c = await toAwaitingApproval(rig);
  assert.equal(runCommand(rig.app, { id: 1, action: "publish", job_id: c.id, revision: "0".repeat(64) }).ok, false);
  assert.equal(runCommand(rig.app, { id: 2, action: "publish", job_id: c.id, revision: c.currentRevision! }).ok, true);
});

test("without a dashboard key the dashboards are view only", async () => {
  const rig = await makeApp();
  const c = await toAwaitingApproval(rig);
  const r = runCommand(rig.app, { id: 1, action: "publish", job_id: c.id, revision: c.currentRevision! });
  assert.equal(r.ok, false);
  assert.match(r.message, /view only/);
});

test("autopilot is off unless switched on", () => {
  assert.equal(loadConfig("config/config.example.json").autopilot!.enabled, false);
  assert.equal(loadConfig("config/config.fixture.json").autopilot, undefined);
});

test("draft text cannot become HTML or Markdown, and only journal paths publish", () => {
  const out = plain('<img src=x onerror=alert(1)> [click](https://bad.example) # h');
  assert.ok(!/<|\]\(/.test(out.replace(/\\\]/g, "")));
  assert.equal(plain("1. first"), "1\\. first");
  assert.equal(slugOf("/blog/a-b/", "/blog/"), "a-b");
  for (const p of ["/privacy/", "/blog/../x/", "/blog/A/", "/blog/a/b/", "/blog/"]) assert.throws(() => slugOf(p, "/blog/"));
  assert.equal(addRelated("---\nrelated: [a, b]\n---\n", "c"), "---\nrelated: [c, a, b]\n---\n");
});
