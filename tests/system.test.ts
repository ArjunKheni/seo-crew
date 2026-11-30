// Catalog, configuration, spend limits, service, CLI and the demo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { adapterStatuses } from "../src/adapters/status.ts";
import { loadCatalog, STATUSES } from "../src/agents/catalog.ts";
import type { AgentRuntime } from "../src/agents/runtime.ts";
import { AgentError } from "../src/agents/runtime.ts";
import { loadConfig, validateConfig, PROJECT_ROOT } from "../src/core/config.ts";
import { JOB_TYPES, ROLES } from "../src/core/types.ts";
import { runDemo } from "../src/demo.ts";
import { spec } from "../src/pipeline/specs.ts";
import { startService } from "../src/service.ts";
import { count, makeApp, startResearch, tempDir, testConfig } from "./helpers.ts";

const node = (args: string[]) => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", ...args], { cwd: PROJECT_ROOT, encoding: "utf8", env: { PATH: process.env.PATH } });

test("the catalog has exactly 200 unique skill IDs, 001 to 200, each fully described", () => {
  const skills = loadCatalog();
  assert.equal(skills.length, 200);
  assert.equal(new Set(skills.map((s) => s.id)).size, 200);
  assert.deepEqual(skills.map((s) => s.id), Array.from({ length: 200 }, (_, i) => String(i + 1).padStart(3, "0")));
  assert.equal(new Set(skills.map((s) => s.name)).size, 200);
  for (const s of skills) assert.ok(ROLES.includes(s.owner) && s.inputs.length && s.output && s.verification && STATUSES.includes(s.status), s.id);
  const check = node(["scripts/build-catalog.ts", "--check"]);
  assert.equal(check.status, 0, check.stderr);
});

test("every job type uses only catalogued capabilities", () => {
  const config = testConfig(), ids = new Set(loadCatalog().map((s) => s.id));
  for (const type of JOB_TYPES.filter((t) => t !== "release")) for (const id of spec(config, type, { objective: "check capabilities", dedupKey: "k:1" }).capabilityIds) assert.ok(ids.has(id), `${type} ${id}`);
});

test("the example config is valid, holds no credentials, and leaves live adapters disabled", () => {
  const config = loadConfig("config/config.example.json");
  const text = readFileSync(join(PROJECT_ROOT, "config/config.example.json"), "utf8");
  assert.doesNotMatch(text, /sk-ant|AIza|PRIVATE KEY|"password"|"apiKey"/i);
  assert.equal(config.site.url, "");
  assert.deepEqual(config.approvers, []);
  const states = Object.fromEntries(adapterStatuses(config, {}).map((s) => [s.name, s.state]));
  assert.deepEqual(states, { claude: "disabled", search_console: "disabled", ga4: "disabled", site: "disabled", release: "disabled", alerts: "fixture", approvals: "disabled" });
});

test("one missing setting disables only its own adapter", () => {
  const config = testConfig((c) => { c.mode = "live"; c.approvers = []; c.analytics.ga4 = { propertyId: "1", credentialsFile: "package.json", ctaClickEvent: "" }; });
  const s = Object.fromEntries(adapterStatuses(config, {}).map((x) => [x.name, x]));
  assert.equal(s.ga4!.state, "live");
  assert.equal(s.search_console!.state, "disabled");
  assert.equal(s.site!.state, "live");
  assert.equal(s.claude!.state, "disabled");
});

test("unsafe configuration is refused", () => {
  const base = () => structuredClone(testConfig()) as any;
  for (const patch of [(c: any) => { c.apiKey = "x"; }, (c: any) => { c.mode = "live"; }, (c: any) => { c.liveModel.enabled = true; }, (c: any) => { c.site.url = "https://user:pw@site.example"; }, (c: any) => { c.worker.heartbeatMs = c.worker.leaseMs; }, (c: any) => { c.site.url = "http://site.example"; }, (c: any) => { c.site.url = "https://site.example/"; }]) {
    const c = base(); patch(c);
    assert.throws(() => validateConfig(c));
  }
});

function liveRuntime(cost: number | null = 0.4): AgentRuntime & { calls: number } {
  const rt = { name: "claude" as const, calls: 0, async run() { rt.calls++; throw new AgentError("model session ended with error_max_turns", cost); } };
  return rt;
}

test("live model jobs are not scheduled without an explicit spend budget", async () => {
  const runtime = liveRuntime();
  const config = testConfig((c) => { c.mode = "live"; c.approvers = []; c.liveModel = { enabled: true, model: "m", spendBudgetUsd: 0, perJobMaxUsd: 0, maxJobsPerDay: 10, maxTurns: 2 }; });
  const { app, worker } = await makeApp({ config, runtime });
  assert.match(app.models.blockedReason()!, /explicit spend budget/);
  startResearch(app);
  assert.equal(await worker.runOne(), null);
  assert.equal(runtime.calls, 0);
  assert.equal(app.jobs.list()[0]!.state, "queued");
});

test("spend is reserved, settled and stops at the budget", async () => {
  const runtime = liveRuntime(0.4);
  const config = testConfig((c) => { c.mode = "live"; c.approvers = []; c.liveModel = { enabled: true, model: "m", spendBudgetUsd: 1, perJobMaxUsd: 0.5, maxJobsPerDay: 10, maxTurns: 2 }; c.worker.backoffBaseMs = 0; c.worker.maxAttempts = 5; });
  const { app, worker } = await makeApp({ config, runtime });
  startResearch(app);
  await worker.drain();
  assert.equal(runtime.calls, 2, "0.4 + 0.4 leaves less than one job's ceiling");
  assert.equal(app.models.spent().toFixed(2), "0.80");
  assert.match(app.models.blockedReason()!, /budget exhausted/);
  assert.equal(count(app, "spend"), 2);
});

test("an unknown cost keeps the whole reservation", async () => {
  const runtime = liveRuntime(null);
  const config = testConfig((c) => { c.mode = "live"; c.approvers = []; c.liveModel = { enabled: true, model: "m", spendBudgetUsd: 1, perJobMaxUsd: 0.5, maxJobsPerDay: 1, maxTurns: 2 }; });
  const { app, worker } = await makeApp({ config, runtime });
  startResearch(app);
  await worker.drain();
  assert.equal(app.models.spent(), 0.5);
  assert.match(app.models.blockedReason()!, /daily model job limit/);
});

test("the service runs scheduled work, reports health and stops cleanly", { timeout: 30_000 }, async () => {
  const config = testConfig((c) => { c.worker.pollMs = 20; c.health.port = 0; c.approvers = []; });
  const service = await startService(config, () => {});
  try {
    const { get } = await import("node:http");
    const health = () => new Promise<any>((resolve, reject) => get({ host: "127.0.0.1", port: service.port, path: "/healthz" }, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve({ status: res.statusCode, ...JSON.parse(b) })); }).on("error", reject));
    for (let i = 0; i < 200 && service.app.jobs.list({ type: "weekly_crawl", state: "completed" }).length === 0; i++) await new Promise((r) => setTimeout(r, 25));
    const h = await health();
    assert.equal(h.status, 200);
    assert.equal(h.mode, "fixture");
    assert.ok(h.lastTick);
    assert.equal(service.app.jobs.list({ type: "availability_check" })[0]!.state, "completed");
  } finally { await service.stop(); }
});

test("the CLI shows status, makes a protected owner key and approves the exact revision", { timeout: 60_000 }, () => {
  const dir = tempDir(), key = join(dir, "owner.pem"), cfg = join(dir, "config.json");
  const made = node(["src/cli.ts", "keygen", "--out", key]);
  assert.equal(made.status, 0, made.stderr);
  assert.equal(statSync(key).mode & 0o777, 0o600);
  assert.ok(!made.stdout.includes("BEGIN PRIVATE KEY"));
  assert.equal(node(["src/cli.ts", "keygen", "--out", key]).status, 1, "never overwrites a key");
  const publicKeyPem = JSON.parse(made.stdout.slice(made.stdout.indexOf("{"))).publicKeyPem;
  writeFileSync(cfg, JSON.stringify(testConfig((c) => { c.approvers = [{ id: "owner", publicKeyPem, simulated: true }]; })));
  const cli = (...a: string[]) => node(["src/cli.ts", ...a, "--config", cfg]);
  assert.equal(cli("research", "Plant care reminders").status, 0);
  assert.equal(cli("worker", "--drain").status, 0);
  const jobs = JSON.parse(cli("status").stdout);
  assert.ok(jobs.jobs.some((j: any) => j.state === "awaiting_approval"));
  const id = cli("jobs", "--state", "awaiting_approval").stdout.match(/job_[a-f0-9]+/)![0];
  const revision = JSON.parse(cli("job", id).stdout).currentRevision;
  const refused = cli("approve", id, "--revision", revision, "--approver", "owner", "--key", key);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /pass --yes/);
  const ok = cli("approve", id, "--revision", revision, "--approver", "owner", "--key", key, "--yes");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /SIMULATED APPROVE/);
  assert.equal(cli("worker", "--drain").status, 0);
  assert.equal(JSON.parse(cli("job", id).stdout).state, "verified");
  for (const c of [["failures"], ["qa", id], ["evidence", id], ["approvals", id], ["releases"], ["incidents"], ["history"], ["doctor"], ["analytics"], ["adapters"], ["show", id], ["catalog"], ["pause"], ["resume"], ["tick"]]) assert.equal(cli(...c).status, 0, c.join(" "));
});

test("the owner can sign on another machine, and observations can be imported", { timeout: 60_000 }, () => {
  const dir = tempDir(), key = join(dir, "owner.pem"), cfg = join(dir, "config.json"), payload = join(dir, "payload.json"), signed = join(dir, "signed.json"), notes = join(dir, "notes.json");
  const publicKeyPem = (() => { const out = node(["src/cli.ts", "keygen", "--out", key]).stdout; return JSON.parse(out.slice(out.indexOf("{"))).publicKeyPem; })();
  writeFileSync(cfg, JSON.stringify(testConfig((c) => { c.approvers = [{ id: "owner", publicKeyPem, simulated: true }]; })));
  const cli = (...a: string[]) => node(["src/cli.ts", ...a, "--config", cfg]);
  cli("research", "Plant care reminders"); cli("worker", "--drain");
  const id = cli("jobs", "--state", "awaiting_approval").stdout.match(/job_[a-f0-9]+/)![0];
  const revision = JSON.parse(cli("job", id).stdout).currentRevision;
  writeFileSync(payload, cli("approval-draft", id, "--revision", revision, "--approver", "owner").stdout);
  const s = node(["src/cli.ts", "sign", "--file", payload, "--key", key]);
  assert.equal(s.status, 0, s.stderr);
  writeFileSync(signed, s.stdout);
  const submitted = cli("submit-approval", "--file", signed);
  assert.equal(submitted.status, 0, submitted.stderr);
  assert.equal(cli("submit-approval", "--file", signed).status, 1, "cannot be replayed");
  writeFileSync(notes, JSON.stringify([{ url: "https://competitor.example/", observedAt: "2026-11-30", note: "manual observation" }]));
  assert.equal(cli("import-observations", "--file", notes).status, 0);
});

test("the demo runs the whole workflow", async () => {
  const quiet: string[] = [];
  const r = await runDemo(tempDir(), (l) => quiet.push(l));
  assert.ok(quiet.some((l) => l.includes("Result: PASS (fixture only)")));
  assert.equal(r.revision.length, 64);
});
