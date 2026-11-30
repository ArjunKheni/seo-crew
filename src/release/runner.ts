// Deterministic release runner. No model is involved. It trusts nothing it can
// re-check: content hash, QA record, owner signature and scope are all verified
// again immediately before applying.
import { renderPage } from "../checks/render.ts";
import { errorText, hashOf, newId, Rejected, withTimeout } from "../core/util.ts";
import type { Approvals, ApprovalPayload } from "../workflow/approvals.ts";
import type { Workflow } from "../workflow/workflow.ts";
import type { Deployment, ReleaseTarget } from "./targets.ts";
import { verifyLive } from "./verify.ts";

export type ReleaseOutcome = { status: "verified" | "verify_failed" | "retry" | "ambiguous"; detail: string };

export class ReleaseRunner {
  wf: Workflow;
  approvals: Approvals;
  target: ReleaseTarget | null;
  constructor(wf: Workflow, approvals: Approvals, target: ReleaseTarget | null) { this.wf = wf; this.approvals = approvals; this.target = target; }
  private get db() { return this.wf.jobs.db; }

  private preflight(jobId: string, revisionHash: string) {
    if (this.db.paused) throw new Rejected("paused", "the system is paused");
    if (!this.target) throw new Rejected("no_release_target", "no release integration is enabled");
    const job = this.wf.jobs.get(jobId);
    if (job.currentRevision !== revisionHash) throw new Rejected("stale_revision", "the candidate changed after this release was requested");
    if (this.wf.isBlocked(revisionHash)) throw new Rejected("blocked", "QA blocked this revision");
    if (!["approved", "releasing", "released", "needs_attention"].includes(job.state)) throw new Rejected("not_approved", `${jobId} is ${job.state}`);
    const { content } = this.wf.candidate(jobId, revisionHash);
    if (!this.wf.qaPassed(jobId, revisionHash)) throw new Rejected("no_qa_pass", "no current QA PASS for this revision");
    const row = this.db.get("SELECT * FROM approvals WHERE job_id = ? AND revision_hash = ? AND superseded = 0 ORDER BY rowid DESC LIMIT 1", jobId, revisionHash);
    if (!row || row.decision !== "approve") throw new Rejected("not_approved", "no owner approval for this revision");
    const payload: ApprovalPayload = this.approvals.authenticate({ payload: JSON.parse(row.payload), signature: row.signature });
    if (payload.decision !== "approve" || payload.jobId !== jobId || payload.revisionHash !== revisionHash) throw new Rejected("unauthorized", "the signed approval does not cover this release");
    if (payload.scope.url !== content.canonical || payload.scope.site !== job.siteScope || content.canonical !== this.wf.config.site.url + content.path) throw new Rejected("out_of_scope", "approval scope does not match the candidate and configured site");
    if (payload.simulated && !this.target.acceptsSimulatedApprovals) throw new Rejected("unauthorized", "a simulated approval cannot release to a real target");
    return { job, content, approvalId: row.id as string };
  }

  private finishApplied(jobId: string, key: string, dep: Deployment): void {
    this.db.tx(() => {
      this.db.run("UPDATE releases SET status = 'applied', deployment_id = ?, rollback = ?, updated_at = ? WHERE idempotency_key = ?", dep.deploymentId, JSON.stringify(dep.previous), this.db.clock.now(), key);
      const state = this.wf.jobs.get(jobId).state;
      if (state === "approved") this.wf.jobs.transition(jobId, "releasing", "release_runner", "found applied");
      if (["approved", "releasing", "needs_attention"].includes(state)) this.wf.jobs.transition(jobId, "released", "release_runner", `deployment ${dep.deploymentId}`);
    });
  }
  private ambiguous(jobId: string, key: string, why: string): ReleaseOutcome {
    this.db.tx(() => {
      this.db.run("UPDATE releases SET status = 'ambiguous', updated_at = ? WHERE idempotency_key = ?", this.db.clock.now(), key);
      if (this.wf.jobs.get(jobId).state !== "needs_attention") this.wf.jobs.transition(jobId, "needs_attention", "release_runner", why);
      this.wf.incident(`release:${key}`, "release_ambiguous", "critical", `Release outcome unknown for ${jobId}: ${why}. Run reconcile; do not release again.`, jobId);
    });
    return { status: "ambiguous", detail: why };
  }

  /** Applies once. Safe to call again after a crash or timeout: it reconciles first. */
  async run(jobId: string, revisionHash: string, timeoutMs: number): Promise<ReleaseOutcome> {
    let ctx: ReturnType<ReleaseRunner["preflight"]>;
    try { ctx = this.preflight(jobId, revisionHash); }
    catch (e) { this.db.audit("release_runner", "release.refused", jobId, { revision: revisionHash, error: errorText(e) }); throw e; }
    const target = this.target!;
    const { content, approvalId } = ctx;
    const key = hashOf({ site: ctx.job.siteScope, url: content.canonical, revisionHash, target: target.name });
    const existing = this.db.get("SELECT * FROM releases WHERE idempotency_key = ?", key);

    if (existing) {
      if (existing.status === "verified") return { status: "verified", detail: "already released and verified" };
      if (existing.status === "verify_failed") return { status: "verify_failed", detail: "the live check already failed; see the incident" };
      const found = await target.lookup(key).catch(() => ({ status: "unknown" as const }));
      if (found.status === "unknown") return this.ambiguous(jobId, key, "the deployment system cannot say whether it applied");
      if (found.status === "applied") { this.finishApplied(jobId, key, found); return this.verify(jobId, revisionHash, key); }
    } else {
      this.db.run("INSERT INTO releases (id, job_id, revision_hash, approval_id, idempotency_key, status, target, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'intent', ?, ?, ?)", newId("rel"), jobId, revisionHash, approvalId, key, target.name, this.db.clock.now(), this.db.clock.now());
    }

    // Recorded as intent before the call, so a crash here is reconciled, not repeated.
    this.db.tx(() => {
      this.preflight(jobId, revisionHash);
      const state = this.wf.jobs.get(jobId).state;
      if (state === "needs_attention") this.wf.jobs.transition(jobId, "approved", "release_runner", "reconciled: not applied");
      if (this.wf.jobs.get(jobId).state === "approved") this.wf.jobs.transition(jobId, "releasing", "release_runner", `applying to ${target.name}`);
      this.db.run("UPDATE releases SET status = 'intent', attempts = attempts + 1, approval_id = ?, updated_at = ? WHERE idempotency_key = ?", approvalId, this.db.clock.now(), key);
    });
    try {
      const dep = await withTimeout(timeoutMs, "release", (signal) => target.apply({ idempotencyKey: key, path: content.path, revisionHash, html: renderPage(content, revisionHash), candidate: content }, signal));
      this.finishApplied(jobId, key, dep);
    } catch (e) {
      const found = await target.lookup(key).catch(() => ({ status: "unknown" as const }));
      this.db.audit("release_runner", "release.reconciled", jobId, { error: errorText(e), found: found.status });
      if (found.status === "unknown") return this.ambiguous(jobId, key, errorText(e));
      if (found.status === "absent") {
        this.db.tx(() => {
          this.db.run("UPDATE releases SET status = 'absent', updated_at = ? WHERE idempotency_key = ?", this.db.clock.now(), key);
          this.wf.jobs.transition(jobId, "approved", "release_runner", `not applied: ${errorText(e)}`);
        });
        return { status: "retry", detail: errorText(e) };
      }
      this.finishApplied(jobId, key, found);
    }
    return this.verify(jobId, revisionHash, key);
  }

  private async verify(jobId: string, revisionHash: string, key: string): Promise<ReleaseOutcome> {
    const { content } = this.wf.candidate(jobId, revisionHash);
    const checks = await verifyLive(this.target!, content, revisionHash, this.wf.config.site.url);
    const failed = checks.filter((c) => c.verdict !== "PASS");
    this.db.tx(() => {
      this.db.run("UPDATE releases SET status = ?, checks = ?, updated_at = ? WHERE idempotency_key = ?", failed.length ? "verify_failed" : "verified", JSON.stringify(checks), this.db.clock.now(), key);
      if (this.wf.jobs.get(jobId).state === "released") this.wf.jobs.transition(jobId, failed.length ? "needs_attention" : "verified", "release_runner", failed.length ? `live checks failed: ${failed.map((f) => f.id).join(", ")}` : "live checks passed");
      if (failed.length) this.wf.incident(`verify:${key}`, "post_release_failure", "critical", `${content.canonical} failed ${failed.map((f) => `${f.id} (${f.detail})`).join("; ")}. Previous content is kept in the release record for rollback.`, jobId);
      else this.wf.resolveIncident(`release:${key}`);
    });
    return failed.length ? { status: "verify_failed", detail: failed.map((f) => f.id).join(", ") } : { status: "verified", detail: `${checks.length} live checks passed` };
  }
}
