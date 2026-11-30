// Required failures: changed revision, blocked candidate, unauthorized approval or release.
import assert from "node:assert/strict";
import { test } from "node:test";
import { resubmitCandidate } from "../src/app.ts";
import { hashOf } from "../src/core/util.ts";
import { spec } from "../src/pipeline/specs.ts";
import { generateOwnerKey } from "../src/workflow/approvals.ts";
import { candidateOf, count, currentPage, edited, makeApp, rejects, sign, startResearch, toAwaitingApproval } from "./helpers.ts";

test("a changed revision cannot reuse an approval", async () => {
  const rig = await makeApp(); const { app, worker, target } = rig;
  const c = await toAwaitingApproval(rig);
  const approvalA = sign(app, c.id);
  const revisionA = c.currentRevision!;
  app.approvals.record(approvalA);
  assert.equal(app.jobs.get(c.id).state, "approved");

  const revisionB = resubmitCandidate(app, c.id, edited(currentPage(app, c.id)), "operator");
  assert.notEqual(revisionB, revisionA);
  assert.equal(app.jobs.get(c.id).state, "qa_pending");
  assert.equal(app.wf.qaPassed(c.id, revisionA), null, "old QA is void");
  assert.equal(count(app, "approvals", "superseded = 1"), 1, "old approval is void");

  await worker.drain(); // the old release job runs and is refused; the new revision passes QA again
  assert.equal(target.applyCalls, 0);
  const releaseJob = app.jobs.list({ type: "release" })[0]!;
  assert.equal(releaseJob.state, "failed");
  assert.match(releaseJob.lastError!, /stale_revision/);
  const after = app.jobs.get(c.id);
  assert.equal(after.state, "awaiting_approval");
  assert.throws(() => app.approvals.record(approvalA), rejects("stale_revision"));
  await assert.rejects(app.releases.run(c.id, revisionA, 1000), rejects("stale_revision"));
  await assert.rejects(app.releases.run(c.id, revisionB, 1000), rejects("not_approved"));

  app.approvals.record(sign(app, c.id));
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "verified");
  assert.equal(app.db.get("SELECT revision_hash r FROM releases")!.r, revisionB);
  assert.equal(target.applyCalls, 1);
});

test("returning to an earlier revision does not revive its approval", async () => {
  const rig = await makeApp(); const { app, worker } = rig;
  const c = await toAwaitingApproval(rig);
  const original = currentPage(app, c.id);
  const approval = sign(app, c.id);
  app.approvals.record(approval);
  resubmitCandidate(app, c.id, edited(structuredClone(original)), "operator");
  resubmitCandidate(app, c.id, original, "operator");
  assert.equal(app.jobs.get(c.id).currentRevision, hashOf(original));
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "awaiting_approval", "must be reviewed and approved again");
  assert.throws(() => app.approvals.record(approval), rejects("replayed"));
});

test("a blocked candidate cannot publish", async () => {
  const rig = await makeApp(); const { app, worker, runtime, target } = rig;
  runtime.overrides.draft_page = async () => {
    const { FixtureRuntime } = await import("../src/agents/fixture.ts");
    const page: any = (await new FixtureRuntime(runtime.dir, runtime.vars).run({ jobType: "draft_page", role: "content", context: { qa_feedback: [1] } } as any)).output;
    page.blocks.push({ kind: "testimonial", text: "“This app changed how I dress every morning” — Priya", claimIds: [] });
    return page;
  };
  startResearch(app);
  await worker.drain();
  const c = candidateOf(app);
  assert.equal(c.state, "blocked");
  const rev = c.currentRevision!;
  assert.equal(app.wf.qaRecords(c.id)[0]!.verdict, "BLOCK");
  assert.throws(() => app.approvals.record(sign(app, c.id)), rejects("bad_state"));
  await assert.rejects(app.releases.run(c.id, rev, 1000), rejects("blocked"));

  // Even a forced state and a genuine signature cannot lift a block.
  app.db.run("UPDATE jobs SET state = 'awaiting_approval' WHERE id = ?", c.id);
  assert.throws(() => app.approvals.record(sign(app, c.id)), rejects("no_qa_pass"));
  app.db.run("UPDATE jobs SET state = 'approved' WHERE id = ?", c.id);
  await assert.rejects(app.releases.run(c.id, rev, 1000), rejects("blocked"));
  app.db.run("UPDATE jobs SET state = 'blocked' WHERE id = ?", c.id);

  // A retry that produces the same content stays unpublishable.
  app.jobs.retry(c.id, "operator");
  await worker.drain();
  assert.equal(app.jobs.get(c.id).state, "needs_attention");
  assert.equal(app.wf.isBlocked(rev), true);
  assert.equal(target.applyCalls, 0);
});

test("unauthorized approvals are rejected and audited", async () => {
  const rig = await makeApp(); const { app, clock, target } = rig;
  const c = await toAwaitingApproval(rig);
  assert.throws(() => app.approvals.record(sign(app, c.id, { key: generateOwnerKey().privateKeyPem })), rejects("unauthorized"));
  const tampered = sign(app, c.id); tampered.payload = { ...tampered.payload, expiresAt: tampered.payload.expiresAt + 1 };
  assert.throws(() => app.approvals.record(tampered), rejects("unauthorized"));
  assert.throws(() => app.approvals.record(sign(app, c.id, { patch: { approverId: "someone-else" } })), rejects("unauthorized"));
  assert.throws(() => app.approvals.record(sign(app, c.id, { patch: { simulated: false } })), rejects("unauthorized"));
  assert.throws(() => app.approvals.record(sign(app, c.id, { patch: { scope: { site: "sproutlog", url: "https://sproutlog.example/other/", action: "publish" } } })), rejects("out_of_scope"));
  assert.throws(() => app.approvals.record({ payload: { approved: true } as any, signature: "x" }));
  assert.throws(() => app.approvals.draft(c.id, "director", c.currentRevision!, "approve"), rejects("unknown_approver"));
  const old = sign(app, c.id);
  clock.advance(25 * 3_600_000);
  assert.throws(() => app.approvals.record(old), rejects("expired"));
  assert.equal(app.jobs.get(c.id).state, "awaiting_approval");
  assert.equal(count(app, "approvals"), 0);
  assert.ok(count(app, "audit", "action = 'approval.refused'") >= 6);
  assert.equal(target.applyCalls, 0);
});

test("unauthorized release attempts are rejected", async () => {
  const rig = await makeApp(); const { app, worker, target } = rig;
  const c = await toAwaitingApproval(rig);
  const rev = c.currentRevision!;
  await assert.rejects(app.releases.run(c.id, rev, 1000), rejects("not_approved"));

  // A forged approval row and state, written straight into the database.
  app.db.run("UPDATE jobs SET state = 'approved' WHERE id = ?", c.id);
  await assert.rejects(app.releases.run(c.id, rev, 1000), rejects("not_approved"));
  const forged = sign(app, c.id, { key: generateOwnerKey().privateKeyPem });
  app.db.run("INSERT INTO approvals VALUES ('apr_forged', ?, ?, 'test-owner', 'approve', ?, ?, 1, ?, ?, 'forged', 0)", c.id, rev, JSON.stringify(forged.payload), forged.signature, forged.payload.signedAt, forged.payload.expiresAt);
  await assert.rejects(app.releases.run(c.id, rev, 1000), rejects("unauthorized"));
  assert.equal(target.applyCalls, 0);
  assert.ok(count(app, "audit", "action = 'release.refused'") >= 3);

  // No role but the release runner can create a release job, and no model role can be granted release.
  const release = { ...spec(app.config, "research_brief", { objective: "try to release", dedupKey: "x:1" }), type: "release" as const };
  assert.throws(() => app.jobs.enqueue(release, "director"), rejects("forbidden"));
  assert.throws(() => app.jobs.enqueue({ ...spec(app.config, "draft_page", { objective: "grant release", dedupKey: "x:2" }), allowedActions: ["apply_release"] }, "content"), rejects("forbidden"));
  await worker.drain();
  assert.equal(target.applyCalls, 0);
});

test("a simulated approval cannot release to a real target", async () => {
  const rig = await makeApp(); const { app, target } = rig;
  const c = await toAwaitingApproval(rig);
  app.approvals.record(sign(app, c.id));
  target.acceptsSimulatedApprovals = false;
  await assert.rejects(app.releases.run(c.id, c.currentRevision!, 1000), rejects("unauthorized"));
  assert.equal(target.applyCalls, 0);
});

test("owner rejection sends the candidate back with the reason", async () => {
  const rig = await makeApp(); const { app, worker, runtime } = rig;
  const c = await toAwaitingApproval(rig);
  runtime.calls.length = 0;
  app.approvals.record(sign(app, c.id, { decision: "reject" }));
  assert.equal(app.jobs.get(c.id).state, "queued");
  await worker.drain();
  const feedback = runtime.calls.find((r) => r.jobType === "draft_page")!.context.qa_feedback as { id: string; detail: string }[];
  assert.ok(feedback.some((f) => f.id === "owner-rejection" && f.detail === "needs a clearer example"));
  // The fixture author has nothing new to say, so a person is asked to look.
  assert.equal(app.jobs.get(c.id).state, "needs_attention");
});

test("evidence snapshots follow the work to QA", async () => {
  const rig = await makeApp(); const { app } = rig;
  const c = await toAwaitingApproval(rig);
  assert.equal(c.evidenceSnapshotIds.length, 2);
  for (const j of app.jobs.list({ type: "qa_review" })) assert.deepEqual(j.evidenceSnapshotIds, c.evidenceSnapshotIds);
});

test("a changed target path is out of scope", async () => {
  const rig = await makeApp(); const { app } = rig;
  const c = await toAwaitingApproval(rig);
  const page = currentPage(app, c.id);
  page.path = "/"; page.canonical = "https://sproutlog.example/";
  assert.throws(() => resubmitCandidate(app, c.id, page, "operator"), rejects("out_of_scope"));
});
