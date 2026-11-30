// Candidate revisions, evidence and QA verdicts. Every rule that protects
// publication lives here or in approvals.ts and release/runner.ts.
import { scanUntrusted } from "../agents/untrusted.ts";
import { parse } from "../core/schema.ts";
import { candidateSchema, evidenceSchema, worst, type Candidate, type CheckResult, type EvidenceInput, type Job, type Verdict } from "../core/types.ts";
import { hashOf, newId, redactText, Rejected } from "../core/util.ts";
import type { JobStore } from "../jobs/store.ts";
import type { Config } from "../core/config.ts";

export interface QaRecord { id: string; jobId: string; revisionHash: string; reviewerId: string; reviewerSession: string; runtime: string; verdict: Verdict; checks: CheckResult[]; summary: string; at: number; superseded: boolean }

export class Workflow {
  jobs: JobStore;
  config: Config;
  constructor(jobs: JobStore, config: Config) { this.jobs = jobs; this.config = config; }
  private get db() { return this.jobs.db; }

  addEvidence(jobId: string, items: EvidenceInput[]): string[] {
    return this.db.tx(() => items.map((raw) => {
      const e = parse(evidenceSchema, raw, "evidence");
      const id = newId("ev");
      const flags = scanUntrusted(`${e.excerpt}\n${e.claim}`);
      this.db.run("INSERT INTO evidence VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, jobId, e.sourceId, e.url ?? null, e.retrievedAt, redactText(e.excerpt), e.claim, JSON.stringify(flags), this.db.clock.now());
      if (flags.length) this.db.audit("evidence", "evidence.flagged", id, { jobId, flags });
      return id;
    }));
  }

  saveArtifact(jobId: string, kind: string, revisionHash: string, content: unknown, createdBy: string): void {
    this.db.run("INSERT OR IGNORE INTO artifacts (job_id, kind, revision_hash, content, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)", jobId, kind, revisionHash, JSON.stringify(content), createdBy, this.db.clock.now());
  }
  artifact<T = unknown>(jobId: string, kind: string, revisionHash?: string): { content: T; revisionHash: string; createdBy: string } | null {
    const rows = this.db.all("SELECT content, revision_hash, created_by FROM artifacts WHERE job_id = ? AND kind = ? ORDER BY seq DESC", jobId, kind);
    const r = revisionHash ? rows.find((x) => x.revision_hash === revisionHash) : rows[0];
    return r ? { content: JSON.parse(r.content) as T, revisionHash: r.revision_hash, createdBy: r.created_by } : null;
  }
  /** The stored candidate, re-hashed so any tampering is caught. */
  candidate(jobId: string, revisionHash: string): { content: Candidate; createdBy: string } {
    const a = this.artifact<Candidate>(jobId, "candidate", revisionHash);
    if (!a) throw new Rejected("no_revision", `${jobId} has no revision ${revisionHash.slice(0, 12)}`);
    if (hashOf(a.content) !== revisionHash) throw new Rejected("artifact_tampered", "stored content does not match its revision hash");
    return a;
  }

  /**
   * Stores a candidate revision and makes it current. Any change voids the QA
   * results and approvals of every other revision. The caller moves the job.
   */
  submitRevision(jobId: string, raw: unknown, createdBy: string): { hash: string; changed: boolean; job: Job } {
    const content = parse(candidateSchema, raw, "candidate");
    return this.db.tx(() => {
      const job = this.jobs.get(jobId);
      if (job.type !== "draft_page") throw new Rejected("not_a_candidate", `${jobId} is not a page candidate`);
      if (!["running", "proposed", "qa_pending", "qa_passed", "awaiting_approval", "approved"].includes(job.state)) throw new Rejected("bad_state", `cannot change the artifact while ${job.state}`);
      const path = content.path.toLowerCase().replace(/\/+$/, "") || "/";
      if (!job.targetUrls.some((t) => (t.toLowerCase().replace(/\/+$/, "") || "/") === path)) throw new Rejected("out_of_scope", `${content.path} is not one of the job's target URLs`);
      const hash = hashOf(content);
      if (hash === job.currentRevision) return { hash, changed: false, job };
      this.saveArtifact(jobId, "candidate", hash, content, createdBy);
      this.db.run("UPDATE jobs SET current_revision = ? WHERE id = ?", hash, jobId);
      this.db.run("UPDATE qa_records SET superseded = 1 WHERE job_id = ? AND revision_hash != ?", jobId, hash);
      this.db.run("UPDATE approvals SET superseded = 1 WHERE job_id = ? AND revision_hash != ?", jobId, hash);
      this.db.audit(createdBy, "revision.submitted", jobId, { revision: hash, previous: job.currentRevision });
      return { hash, changed: true, job: this.jobs.get(jobId) };
    });
  }

  qaRecords(jobId: string): QaRecord[] {
    return this.db.all("SELECT * FROM qa_records WHERE job_id = ? ORDER BY at, rowid", jobId).map((r) => ({
      id: r.id, jobId: r.job_id, revisionHash: r.revision_hash, reviewerId: r.reviewer_id, reviewerSession: r.reviewer_session, runtime: r.runtime,
      verdict: r.verdict, checks: JSON.parse(r.checks), summary: r.summary, at: r.at, superseded: !!r.superseded,
    }));
  }
  /** A block is permanent for that content, whoever resubmits it. */
  isBlocked(revisionHash: string): boolean { return !!this.db.get("SELECT 1 FROM qa_records WHERE revision_hash = ? AND verdict = 'BLOCK'", revisionHash); }
  qaPassed(jobId: string, revisionHash: string): QaRecord | null {
    const latest = this.qaRecords(jobId).filter((r) => r.revisionHash === revisionHash && !r.superseded).at(-1);
    return latest?.verdict === "PASS" && !this.isBlocked(revisionHash) ? latest : null;
  }

  /** Records an independent verdict and moves the candidate. Deterministic failures cannot be outvoted. */
  recordQa(input: { jobId: string; revisionHash: string; reviewerId: string; reviewerSession: string; runtime: string; checks: CheckResult[]; modelVerdict: Verdict; summary: string }): { verdict: Verdict; applied: boolean } {
    return this.db.tx(() => {
      const job = this.jobs.get(input.jobId);
      const author = this.candidate(input.jobId, input.revisionHash).createdBy;
      if (!input.reviewerId.startsWith("qa:") || input.reviewerId === author) throw new Rejected("not_independent", "only a separate QA reviewer can record a verdict");
      let verdict = worst([input.modelVerdict, ...input.checks.map((c) => c.verdict)]);
      if (this.isBlocked(input.revisionHash)) verdict = "BLOCK";
      const current = job.currentRevision === input.revisionHash && job.state === "qa_pending";
      this.db.run("INSERT INTO qa_records VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", newId("qa"), job.id, input.revisionHash, input.reviewerId, input.reviewerSession, input.runtime, verdict, JSON.stringify(input.checks), redactText(input.summary), this.db.clock.now(), current ? 0 : 1);
      this.db.audit(input.reviewerId, "qa.recorded", job.id, { revision: input.revisionHash, verdict, applied: current });
      if (!current) return { verdict, applied: false };
      if (verdict === "PASS") {
        this.jobs.transition(job.id, "qa_passed", input.reviewerId, "QA PASS");
        this.jobs.transition(job.id, "awaiting_approval", "workflow", "waiting for the owner");
      } else if (verdict === "BLOCK") {
        this.jobs.transition(job.id, "blocked", input.reviewerId, "QA BLOCK");
        this.incident(`qa-block:${job.id}:${input.revisionHash}`, "qa_block", "warning", `QA blocked ${job.targetUrls.join(", ")}: ${input.checks.filter((c) => c.verdict === "BLOCK").map((c) => c.id).join(", ") || "reviewer veto"}`, job.id);
      } else {
        this.requestRevision(job.id, input.reviewerId, "QA REVISE");
      }
      return { verdict, applied: true };
    });
  }

  /** Sends a candidate back to its specialist, up to the revision limit. */
  requestRevision(jobId: string, actor: string, reason: string): Job {
    return this.db.tx(() => {
      const job = this.jobs.transition(jobId, "revise", actor, reason);
      if (job.revisionCount + 1 >= this.config.worker.maxRevisions) {
        this.incident(`revisions:${jobId}`, "revision_limit", "warning", `${jobId} reached the revision limit`, jobId);
        return this.jobs.transition(jobId, "needs_attention", "workflow", "revision limit reached");
      }
      this.db.run("UPDATE jobs SET revision_count = revision_count + 1, attempt_count = 0, run_after = ? WHERE id = ?", this.db.clock.now(), jobId);
      return this.jobs.transition(jobId, "queued", "workflow", "requeued for the responsible specialist");
    });
  }

  incident(dedupKey: string, kind: string, severity: "info" | "warning" | "critical", detail: string, jobId: string | null = null): boolean {
    const created = this.db.run("INSERT OR IGNORE INTO incidents (id, dedup_key, kind, severity, job_id, detail, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?)", newId("inc"), dedupKey, kind, severity, jobId, redactText(detail), this.db.clock.now()) === 1;
    if (created) { this.db.audit("system", "incident.opened", dedupKey, { kind, severity, detail }); this.onIncident?.({ kind, severity, detail, jobId }); }
    return created;
  }
  resolveIncident(dedupKey: string): void {
    if (this.db.run("UPDATE incidents SET resolved_at = ? WHERE dedup_key = ? AND resolved_at IS NULL", this.db.clock.now(), dedupKey)) this.db.audit("system", "incident.resolved", dedupKey);
  }
  onIncident?: (i: { kind: string; severity: string; detail: string; jobId: string | null }) => void;
}
