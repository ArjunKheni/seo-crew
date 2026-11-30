import type { App } from "../app.ts";
import { MODEL_JOB_TYPES } from "../agents/roles.ts";
import { errorText, newId, Rejected, withTimeout } from "../core/util.ts";
import { HANDLERS, type Handler } from "../pipeline/handlers.ts";
import type { Job } from "../core/types.ts";

/** Refusals that a retry cannot change. */
const PERMANENT = new Set(["forbidden", "unauthorized", "expired", "blocked", "no_qa_pass", "not_approved", "stale_revision", "out_of_scope", "artifact_tampered", "no_release_target", "bad_transition", "bad_state", "not_found"]);

export class Worker {
  app: App; id: string; handlers: Record<string, Handler>;
  /** The live demo slows jobs down here so each one can be watched. */
  pace?: () => Promise<void>;
  constructor(app: App, id = newId("worker"), handlers: Record<string, Handler> = HANDLERS) { this.app = app; this.id = id; this.handlers = handlers; }

  /** Claims and runs one job. Returns null when nothing is runnable. */
  async runOne(): Promise<Job | null> {
    const { jobs, db, config } = this.app;
    for (const j of jobs.recoverStale()) this.onSettled(j);
    const skip = this.app.models.blockedReason() ? MODEL_JOB_TYPES : [];
    const job = jobs.claim({ workerId: this.id, leaseMs: config.worker.leaseMs, concurrency: config.worker.concurrency, skipTypes: skip });
    if (!job) return null;
    const token = job.leaseToken!;
    const lost = new AbortController();
    const beat = setInterval(() => { try { if (!jobs.heartbeat(job.id, token, config.worker.leaseMs)) lost.abort(); } catch { /* busy database: the next beat retries */ } }, config.worker.heartbeatMs);
    try {
      const commit = await withTimeout(job.timeoutMs, `job ${job.type}`, async (signal) => { await this.pace?.(); return this.handlers[job.type]!(this.app, job, AbortSignal.any([signal, lost.signal])); });
      db.tx(() => { jobs.assertLease(job.id, token); commit(); });
    } catch (e) {
      try {
        if (e instanceof Rejected && e.code === "paused") jobs.fail(job.id, token, e, this.id, true);
        else jobs.fail(job.id, token, e, this.id, !(e instanceof Rejected && PERMANENT.has(e.code)));
      } catch (lease) { db.audit(this.id, "result.discarded", job.id, { error: errorText(e), because: errorText(lease) }); }
    } finally { clearInterval(beat); }
    const after = jobs.get(job.id);
    this.onSettled(after);
    return after;
  }

  /** A child job that ends badly must be visible on its candidate. */
  private onSettled(job: Job): void {
    if (job.state !== "failed" && job.state !== "needs_attention") return;
    const { wf, jobs } = this.app;
    wf.incident(`job:${job.id}`, "job_failed", job.type === "release" ? "critical" : "warning", `${job.type} ${job.id} is ${job.state}: ${job.lastError ?? "see job events"}`, job.id);
    const parentId = job.inputs.candidateJobId;
    if (typeof parentId === "string" && job.state === "failed") {
      const parent = jobs.get(parentId);
      const current = job.inputs.revisionHash === parent.currentRevision; // a job for an older revision changes nothing
      if (current && ["proposed", "qa_pending", "approved", "releasing"].includes(parent.state)) jobs.transition(parent.id, "needs_attention", "workflow", `${job.type} job failed`);
    }
  }

  /** Runs until nothing is runnable now. Used by the CLI, demo and tests. */
  async drain(limit = 100): Promise<number> {
    let n = 0;
    while (n < limit && (await this.runOne())) n++;
    return n;
  }
}
