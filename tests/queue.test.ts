// Required failures: repeated ticks and interrupted workers. Plus queue limits.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { PROJECT_ROOT } from "../src/core/config.ts";
import { MINUTE, ManualClock, systemClock } from "../src/core/util.ts";
import { spec } from "../src/pipeline/specs.ts";
import { Scheduler, windowStart } from "../src/scheduler/scheduler.ts";
import { Worker } from "../src/worker/worker.ts";
import { HANDLERS } from "../src/pipeline/handlers.ts";
import { count, makeApp, NOW, rejects, testConfig } from "./helpers.ts";

const check = (app: any, key: string, patch: object = {}) => app.jobs.enqueue({ ...spec(app.config, "availability_check", { objective: "check availability", dedupKey: key }), ...patch }, "test").job;
const draft = (app: any, key: string, path: string) => app.jobs.enqueue(spec(app.config, "draft_page", { objective: "draft a page", dedupKey: key, targetUrls: [path] }), "test").job;

test("repeated and concurrent schedule ticks create no duplicate work", async () => {
  const config = testConfig();
  const clock = new ManualClock(NOW);
  const a = await makeApp({ config, clock }), b = await makeApp({ config, clock });
  assert.equal(new Scheduler(a.app).tick().length, 4);
  assert.equal(new Scheduler(a.app).tick().length, 0);
  assert.equal(new Scheduler(b.app).tick().length, 0, "a second process sharing the database");
  clock.advance(14 * MINUTE);
  assert.equal(new Scheduler(a.app).tick().length, 0);
  await a.worker.drain();
  assert.equal(new Scheduler(a.app).tick().length, 0, "finished work is not recreated");
  clock.advance(MINUTE);
  assert.equal(new Scheduler(a.app).tick().length, 1, "the next 15-minute window");
  assert.equal(count(a.app, "jobs", "type = 'availability_check'"), 2);
});

test("schedule windows: weekly runs start on Monday", () => {
  const start = windowStart(Date.parse(NOW), 7 * 86_400_000, 4 * 86_400_000 + 6 * 3_600_000);
  assert.equal(new Date(start).toISOString(), "2026-11-30T06:00:00.000Z");
  assert.equal(new Date(start).getUTCDay(), 1);
});

test("an interrupted worker's leased job is recovered and the old worker is fenced off", async () => {
  const rig = await makeApp(); const { app, clock } = rig;
  const job = check(app, "r:1");
  const first = app.jobs.claim({ workerId: "dead", leaseMs: 60_000, concurrency: 1 })!;
  assert.equal(first.id, job.id);
  assert.equal(app.jobs.claim({ workerId: "other", leaseMs: 60_000, concurrency: 1 }), null);
  assert.equal(app.jobs.recoverStale().length, 0, "a live lease is left alone");
  clock.advance(61_000);
  const [recovered] = app.jobs.recoverStale();
  assert.equal(recovered!.state, "queued");
  assert.equal(app.jobs.heartbeat(job.id, first.leaseToken!, 60_000), false);
  assert.throws(() => app.jobs.assertLease(job.id, first.leaseToken!), rejects("lease_lost"));
  assert.throws(() => app.jobs.fail(job.id, first.leaseToken!, new Error("late"), "dead"), rejects("lease_lost"));
  clock.advance(10_000);
  const done = await new Worker(app, "fresh").runOne();
  assert.equal(done!.state, "completed");
  assert.equal(done!.attemptCount, 2);
});

test("a killed worker process leaves a job that another process finishes", { timeout: 30_000 }, async () => {
  const config = testConfig((c) => { c.worker.leaseMs = 400; c.worker.heartbeatMs = 100; c.worker.backoffBaseMs = 0; });
  const script = `
    import { createApp } from ${JSON.stringify(PROJECT_ROOT + "/src/app.ts")};
    import { spec } from ${JSON.stringify(PROJECT_ROOT + "/src/pipeline/specs.ts")};
    import { Worker } from ${JSON.stringify(PROJECT_ROOT + "/src/worker/worker.ts")};
    const app = await createApp(JSON.parse(process.env.CFG));
    app.jobs.enqueue(spec(app.config, "availability_check", { objective: "check availability", dedupKey: "kill:1" }), "child");
    await new Worker(app, "child", { availability_check: () => { console.log("claimed"); return new Promise(() => setInterval(() => {}, 1000)); } }).runOne();`;
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", script], { env: { PATH: process.env.PATH, CFG: JSON.stringify(config) }, stdio: ["ignore", "pipe", "inherit"] });
  await once(child.stdout!, "data");
  child.kill("SIGKILL");
  await once(child, "exit");
  const app = await createApp(config, { clock: systemClock });
  try {
    assert.equal(app.jobs.list()[0]!.state, "running");
    await new Promise((r) => setTimeout(r, 600));
    await new Worker(app, "survivor").drain();
    assert.equal(app.jobs.list()[0]!.state, "completed");
    assert.match(app.db.get("SELECT error FROM failures")!.error, /lease held by child expired/);
  } finally { app.close(); }
});

test("a handler that outlives its lease cannot commit", async () => {
  const rig = await makeApp(); const { app, clock } = rig;
  const job = check(app, "r:2");
  let committed = false;
  await new Worker(app, "slow", { ...HANDLERS, availability_check: async () => { clock.advance(10 * MINUTE); return () => { committed = true; }; } }).runOne();
  assert.equal(committed, false);
  assert.equal(app.jobs.get(job.id).state, "running", "left for recovery");
  assert.equal(count(app, "audit", "action = 'result.discarded'"), 1);
});

test("timeouts retry with backoff, fail terminally, and can be retried by an operator", async () => {
  const rig = await makeApp(); const { app, clock } = rig;
  const job = check(app, "r:3", { timeoutMs: 20 });
  const stuck = new Worker(app, "w", { ...HANDLERS, availability_check: () => new Promise(() => {}) });
  assert.equal((await stuck.runOne())!.state, "queued");
  assert.equal(await stuck.runOne(), null, "backoff delays the retry");
  clock.advance(1000); await stuck.runOne();
  clock.advance(2000); await stuck.runOne();
  assert.equal(app.jobs.get(job.id).state, "failed");
  assert.equal(count(app, "failures", "terminal = 1"), 1);
  assert.equal(count(app, "incidents", "kind = 'job_failed'"), 1);
  app.jobs.retry(job.id, "operator");
  assert.equal((await rig.worker.runOne())!.state, "completed");
});

test("concurrency limit and pause switch", async () => {
  const rig = await makeApp(); const { app } = rig;
  check(app, "c:1"); check(app, "c:2");
  app.db.setSetting("paused", "1");
  assert.equal(await rig.worker.runOne(), null);
  assert.equal(new Scheduler(app).tick().length, 0);
  app.db.setSetting("paused", "0");
  assert.ok(app.jobs.claim({ workerId: "a", leaseMs: 60_000, concurrency: 1 }));
  assert.equal(app.jobs.claim({ workerId: "b", leaseMs: 60_000, concurrency: 1 }), null);
  assert.ok(app.jobs.claim({ workerId: "b", leaseMs: 60_000, concurrency: 2 }));
});

test("overlapping edits of one URL or template are locked", async () => {
  const rig = await makeApp(); const { app } = rig;
  const o = { workerId: "w", leaseMs: 60_000, concurrency: 5 };
  const a = draft(app, "l:1", "/blog/x/"), b = draft(app, "l:2", "/blog/X"), c = draft(app, "l:3", "/blog/y/");
  assert.equal(app.jobs.claim(o)!.id, a.id);
  assert.equal(app.jobs.claim(o)!.id, c.id, "the same URL waits");
  assert.equal(app.jobs.claim(o), null);
  app.jobs.transition(a.id, "failed", "test", "done");
  assert.equal(app.jobs.claim(o)!.id, b.id);
});

test("invalid jobs, transitions and history rewrites are refused", async () => {
  const rig = await makeApp(); const { app } = rig;
  const job = check(app, "v:1");
  assert.throws(() => app.jobs.enqueue({ ...spec(app.config, "availability_check", { objective: "check availability", dedupKey: "v:2" }), capabilityIds: ["1"] }, "test"), /job failed validation/);
  assert.throws(() => app.jobs.enqueue({ ...spec(app.config, "availability_check", { objective: "check availability", dedupKey: "v:3" }), approved: true } as any, "test"), /unknown field/);
  assert.throws(() => app.jobs.transition(job.id, "verified", "test", "skip"), rejects("bad_transition"));
  assert.throws(() => app.db.run("DELETE FROM audit"), /append-only/);
  assert.throws(() => app.db.run("UPDATE audit SET actor = 'x'"), /append-only/);
});
