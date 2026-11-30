// Release idempotency, reconciliation and post-release verification.
import assert from "node:assert/strict";
import { test } from "node:test";
import { count, makeApp, rejects, sign, toAwaitingApproval } from "./helpers.ts";

async function approved() {
  const rig = await makeApp();
  const c = await toAwaitingApproval(rig);
  rig.app.approvals.record(sign(rig.app, c.id));
  return { ...rig, c, rev: c.currentRevision! };
}

test("releasing twice applies once", async () => {
  const { app, worker, target, c, rev } = await approved();
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "verified");
  assert.equal((await app.releases.run(c.id, rev, 1000).catch((e) => ({ status: e.code }))).status, "not_approved");
  assert.equal(target.applyCalls, 1);
  assert.equal(count(app, "releases"), 1);
});

test("an error after apply is reconciled, not repeated", async () => {
  const { app, worker, target, c } = await approved();
  target.faults.failAfterApply = true;
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "verified");
  assert.equal(target.applyCalls, 1);
});

test("a timeout after apply is reconciled", async () => {
  const { app, target, c, rev } = await approved();
  target.faults.hangAfterApply = true;
  assert.equal((await app.releases.run(c.id, rev, 50)).status, "verified");
  assert.equal(target.applyCalls, 1);
});

test("a refused apply is retried with backoff", async () => {
  const { app, worker, clock, target, c } = await approved();
  target.faults.failBeforeApply = true;
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "approved");
  assert.equal(app.jobs.list({ type: "release" })[0]!.state, "queued");
  target.faults.failBeforeApply = false;
  clock.advance(5000);
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "verified");
  assert.equal(count(app, "releases"), 1);
});

test("an ambiguous result stops and waits for reconciliation", async () => {
  const { app, worker, target, c, rev } = await approved();
  target.faults.failAfterApply = true; target.faults.lookupUnknown = true;
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "needs_attention");
  assert.throws(() => app.jobs.retry(c.id, "operator"), rejects("reconcile_first"));
  assert.equal((await app.releases.run(c.id, rev, 1000)).status, "ambiguous");
  assert.equal(target.applyCalls, 1, "never a second attempt while unknown");
  target.faults = {};
  assert.equal((await app.releases.run(c.id, rev, 1000)).status, "verified");
  assert.equal(target.applyCalls, 1);
  assert.equal(count(app, "incidents", "kind = 'release_ambiguous' AND resolved_at IS NULL"), 0);
});

test("a crash during release is recovered without a second apply", async () => {
  const { app, worker, clock, target, c, rev } = await approved();
  // The worker claims the release job, the target applies, then the process "dies".
  const job = app.jobs.claim({ workerId: "dead", leaseMs: 60_000, concurrency: 1 })!;
  assert.equal(job.type, "release");
  const realApply = target.apply.bind(target);
  let die: (e: Error) => void = () => {};
  target.apply = async (req, signal) => { await realApply(req, signal); return new Promise((_, reject) => { die = reject; }); };
  const abandoned = app.releases.run(c.id, rev, 60_000).catch(() => {});
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(app.jobs.get(c.id).state, "releasing");
  target.apply = realApply;
  clock.advance(61_000);
  await worker.drain();
  clock.advance(10_000);
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "verified");
  assert.equal(target.applyCalls, 1);
  die(new Error("the dead process never returns")); // ends the abandoned call and its timer
  await abandoned;
  assert.equal(app.jobs.get(c.id).state, "verified");
});

test("a failed live check opens an incident and keeps rollback information", async () => {
  const { app, worker, target, c } = await approved();
  target.faults.corruptLive = true;
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "needs_attention");
  const r = app.db.get("SELECT * FROM releases")!;
  assert.equal(r.status, "verify_failed");
  assert.ok("body" in JSON.parse(r.rollback), "previous content (null for a new page) is recorded");
  assert.equal(count(app, "incidents", "kind = 'post_release_failure' AND severity = 'critical'"), 1);
  assert.throws(() => app.jobs.retry(c.id, "operator"), rejects("reconcile_first"));
});

test("pause stops a release", async () => {
  const { app, target, c, rev } = await approved();
  app.db.setSetting("paused", "1");
  await assert.rejects(app.releases.run(c.id, rev, 1000), rejects("paused"));
  assert.equal(target.applyCalls, 0);
});

test("with no release integration nothing is released", async () => {
  const { app, worker, c } = await approved();
  app.releases.target = null;
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "needs_attention");
  assert.match(app.jobs.list({ type: "release" })[0]!.lastError!, /no_release_target/);
});
