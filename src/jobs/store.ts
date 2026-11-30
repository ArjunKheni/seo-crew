import { parse } from "../core/schema.ts";
import { jobSpecSchema, type Job, type JobSpec, type JobType, type State } from "../core/types.ts";
import { errorText, newId, redactText, Rejected } from "../core/util.ts";
import type { Db, Row } from "../db/db.ts";
import { assertRoleMay } from "../agents/roles.ts";

export const TRANSITIONS: Record<State, State[]> = {
  queued: ["running", "needs_attention", "failed"],
  running: ["proposed", "completed", "queued", "failed", "needs_attention"],
  proposed: ["qa_pending", "needs_attention"],
  qa_pending: ["qa_passed", "revise", "blocked", "needs_attention", "qa_pending"],
  qa_passed: ["awaiting_approval", "qa_pending"],
  awaiting_approval: ["approved", "revise", "qa_pending", "needs_attention"],
  approved: ["releasing", "qa_pending", "needs_attention"],
  releasing: ["released", "approved", "needs_attention"],
  released: ["verified", "needs_attention"],
  verified: [],
  completed: [],
  revise: ["queued", "needs_attention"],
  blocked: ["queued"],
  failed: ["queued"],
  needs_attention: ["queued", "released", "approved", "qa_pending"],
};
/** States after which a job no longer holds its target locks. */
const RELEASES_LOCK: State[] = ["verified", "completed", "failed", "blocked"];

export const toJob = (r: Row): Job => ({
  ...(JSON.parse(r.spec) as JobSpec),
  id: r.id, state: r.state, attemptCount: r.attempt_count, revisionCount: r.revision_count, runAfter: r.run_after,
  leaseOwner: r.lease_owner, leaseToken: r.lease_token, leaseExpiresAt: r.lease_expires_at,
  currentRevision: r.current_revision, parentJobId: r.parent_job_id, lastError: r.last_error,
  createdAt: r.created_at, updatedAt: r.updated_at,
});

export interface ClaimOptions { workerId: string; leaseMs: number; concurrency: number; skipTypes?: JobType[] }

export class JobStore {
  db: Db;
  backoffBaseMs: number;
  constructor(db: Db, backoffBaseMs = 1000) { this.db = db; this.backoffBaseMs = backoffBaseMs; }

  get(id: string): Job {
    const r = this.db.get("SELECT * FROM jobs WHERE id = ?", id);
    if (!r) throw new Rejected("not_found", `no job ${id}`);
    return toJob(r);
  }
  list(filter: { state?: State; type?: JobType } = {}): Job[] {
    return this.db.all("SELECT * FROM jobs ORDER BY created_at, rowid").map(toJob)
      .filter((j) => (!filter.state || j.state === filter.state) && (!filter.type || j.type === filter.type));
  }

  /** Creates a job once per dedup key. Returns the existing job on a repeat. */
  enqueue(spec: JobSpec, actor: string, parentJobId: string | null = null): { job: Job; created: boolean } {
    const s = parse(jobSpecSchema, spec, "job");
    assertRoleMay(s.role, s.type, s.allowedActions);
    return this.db.tx(() => {
      const existing = this.db.get("SELECT * FROM jobs WHERE dedup_key = ?", s.dedupKey);
      if (existing) return { job: toJob(existing), created: false };
      const id = newId("job"), now = this.db.clock.now();
      this.db.run("INSERT INTO jobs (id, type, role, state, site, dedup_key, spec, run_after, parent_job_id, created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?)",
        id, s.type, s.role, s.siteScope, s.dedupKey, JSON.stringify(s), now, parentJobId, now, now);
      this.db.run("INSERT INTO job_events (job_id, from_state, to_state, actor, reason, at) VALUES (?, NULL, 'queued', ?, 'created', ?)", id, actor, now);
      this.db.audit(actor, "job.created", id, { type: s.type, role: s.role, targets: s.targetUrls });
      return { job: this.get(id), created: true };
    });
  }

  /** The only way a job changes state. Leaving `running` always drops the lease. */
  transition(id: string, to: State, actor: string, reason: string): Job {
    return this.db.tx(() => {
      const job = this.get(id);
      if (!TRANSITIONS[job.state].includes(to)) throw new Rejected("bad_transition", `${id}: ${job.state} → ${to} is not allowed`);
      const now = this.db.clock.now();
      this.db.run("UPDATE jobs SET state = ?, updated_at = ? WHERE id = ?", to, now, id);
      if (to !== "running") this.db.run("UPDATE jobs SET lease_owner = NULL, lease_token = NULL, lease_expires_at = NULL WHERE id = ?", id);
      this.db.run("INSERT INTO job_events (job_id, from_state, to_state, actor, reason, at) VALUES (?, ?, ?, ?, ?, ?)", id, job.state, to, actor, redactText(reason), now);
      this.db.audit(actor, "job.state", id, { from: job.state, to, reason });
      if (RELEASES_LOCK.includes(to)) this.db.run("DELETE FROM job_locks WHERE job_id = ?", id);
      return this.get(id);
    });
  }

  /** Locks every target for an editing job, or none. */
  private lock(job: Job): boolean {
    if (!job.allowedActions.includes("write_draft")) return true;
    const targets = [...job.targetUrls, ...(typeof job.inputs.template === "string" ? [`template:${job.inputs.template}`] : [])].map((t) => `${job.siteScope}|${t.toLowerCase().replace(/\/+$/, "") || "/"}`);
    for (const t of targets) {
      const holder = this.db.get("SELECT job_id FROM job_locks WHERE target = ?", t);
      if (holder && holder.job_id !== job.id) return false;
    }
    for (const t of targets) this.db.run("INSERT OR IGNORE INTO job_locks VALUES (?, ?, ?)", t, job.id, this.db.clock.now());
    return true;
  }

  /** Atomically takes the oldest runnable job. */
  claim(o: ClaimOptions): Job | null {
    return this.db.tx(() => {
      if (this.db.paused) return null;
      const now = this.db.clock.now();
      const running = this.db.get("SELECT count(*) n FROM jobs WHERE state = 'running'")!.n as number;
      if (running >= o.concurrency) return null;
      for (const row of this.db.all("SELECT * FROM jobs WHERE state = 'queued' AND run_after <= ? ORDER BY run_after, created_at, rowid", now)) {
        const job = toJob(row);
        if (o.skipTypes?.includes(job.type) || !this.lock(job)) continue;
        const token = newId("lease");
        this.db.run("UPDATE jobs SET lease_owner = ?, lease_token = ?, lease_expires_at = ?, attempt_count = attempt_count + 1 WHERE id = ?", o.workerId, token, now + o.leaseMs, job.id);
        return this.transition(job.id, "running", o.workerId, `attempt ${job.attemptCount + 1}`);
      }
      return null;
    });
  }

  heartbeat(id: string, token: string, leaseMs: number): boolean {
    const now = this.db.clock.now();
    return this.db.run("UPDATE jobs SET lease_expires_at = ?, updated_at = ? WHERE id = ? AND lease_token = ? AND state = 'running' AND lease_expires_at > ?", now + leaseMs, now, id, token, now) === 1;
  }

  /** Fencing: only the current, unexpired lease holder may commit results. Call inside the commit transaction. */
  assertLease(id: string, token: string): Job {
    const job = this.get(id);
    if (job.state !== "running" || job.leaseToken !== token || (job.leaseExpiresAt ?? 0) <= this.db.clock.now()) {
      throw new Rejected("lease_lost", `worker no longer holds the lease on ${id}`);
    }
    return job;
  }

  private recordFailure(job: Job, error: string, actor: string): Job {
    const terminal = job.attemptCount >= job.maxAttempts;
    const now = this.db.clock.now();
    this.db.run("INSERT INTO failures (job_id, attempt, error, terminal, at) VALUES (?, ?, ?, ?, ?)", job.id, job.attemptCount, error, terminal ? 1 : 0, now);
    this.db.run("UPDATE jobs SET last_error = ?, run_after = ? WHERE id = ?", error, now + Math.min(this.backoffBaseMs * 2 ** (job.attemptCount - 1), 15 * 60_000), job.id);
    return this.transition(job.id, terminal ? "failed" : "queued", actor, terminal ? `failed after ${job.attemptCount} attempts: ${error}` : `retry with backoff: ${error}`);
  }

  fail(id: string, token: string, error: unknown, actor: string, retryable = true): Job {
    return this.db.tx(() => {
      const job = this.assertLease(id, token);
      return this.recordFailure(retryable ? job : { ...job, maxAttempts: job.attemptCount }, errorText(error), actor);
    });
  }

  /** Requeues (or terminally fails) running jobs whose lease expired. */
  recoverStale(): Job[] {
    return this.db.tx(() =>
      this.db.all("SELECT * FROM jobs WHERE state = 'running' AND lease_expires_at <= ?", this.db.clock.now())
        .map((r) => this.recordFailure(toJob(r), `lease held by ${r.lease_owner} expired`, "recovery")));
  }

  /** Operator retry of a terminal or stuck job. Never used to repeat a release. */
  retry(id: string, operator: string): Job {
    return this.db.tx(() => {
      const job = this.get(id);
      if (!["failed", "blocked", "needs_attention"].includes(job.state)) throw new Rejected("not_retryable", `${id} is ${job.state}`);
      if (this.db.get("SELECT 1 FROM releases WHERE job_id = ? AND status IN ('intent','applied','ambiguous','verify_failed')", id)) {
        throw new Rejected("reconcile_first", `${id} has a release in flight or applied; run reconcile, not retry`);
      }
      this.db.run("UPDATE jobs SET attempt_count = 0, revision_count = 0, run_after = ?, last_error = NULL WHERE id = ?", this.db.clock.now(), id);
      return this.transition(id, "queued", operator, "operator retry");
    });
  }
}
