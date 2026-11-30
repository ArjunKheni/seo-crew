// Owner decisions are Ed25519 signatures over one exact revision. The service
// holds public keys only, so no agent, draft or database row can create one.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { obj, oneOf, opt, parse, str, bool, num, type Infer } from "../core/schema.ts";
import { canonicalJson, newId, redactText, Rejected, errorText, DAY, HOUR, MINUTE } from "../core/util.ts";
import type { Workflow } from "./workflow.ts";
import type { Job, JobSpec } from "../core/types.ts";

export const approvalPayloadSchema = obj({
  v: num({ min: 1, max: 1 }),
  jobId: str({ min: 1 }),
  revisionHash: str({ min: 64, max: 64, pattern: /^[a-f0-9]+$/ }),
  decision: oneOf(["approve", "reject"]),
  scope: obj({ site: str({ min: 1 }), url: str({ min: 1 }), action: oneOf(["publish"]) }),
  approverId: str({ min: 1 }),
  signedAt: num({ int: true }),
  expiresAt: num({ int: true }),
  nonce: str({ min: 8, max: 80 }),
  simulated: bool,
  reason: opt(str({ max: 1000 })),
});
export type ApprovalPayload = Infer<typeof approvalPayloadSchema>;
export interface SignedApproval { payload: ApprovalPayload; signature: string }

export function generateOwnerKey(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(), privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
}
export function signApproval(payload: ApprovalPayload, privateKeyPem: string): SignedApproval {
  return { payload, signature: sign(null, Buffer.from(canonicalJson(payload)), createPrivateKey(privateKeyPem)).toString("base64") };
}

export class Approvals {
  wf: Workflow;
  constructor(wf: Workflow) { this.wf = wf; }
  private get db() { return this.wf.jobs.db; }

  /** The exact statement the owner is about to sign. */
  draft(jobId: string, approverId: string, revisionHash: string, decision: "approve" | "reject", reason?: string): ApprovalPayload {
    const job = this.wf.jobs.get(jobId);
    const approver = this.wf.config.approvers.find((a) => a.id === approverId);
    if (!approver) throw new Rejected("unknown_approver", `${approverId} is not a configured approver`);
    const { content } = this.wf.candidate(jobId, revisionHash);
    const now = this.db.clock.now();
    return { v: 1, jobId, revisionHash, decision, scope: { site: job.siteScope, url: content.canonical, action: "publish" }, approverId, signedAt: now, expiresAt: now + Math.min(this.wf.config.approvalTtlHours * HOUR, 30 * DAY), nonce: newId("n"), simulated: approver.simulated, ...(reason ? { reason } : {}) };
  }

  /** Throws unless the signature is from a configured approver and unexpired. */
  authenticate(s: SignedApproval): ApprovalPayload {
    const p = parse(approvalPayloadSchema, s?.payload, "approval");
    const approver = this.wf.config.approvers.find((a) => a.id === p.approverId);
    if (!approver) throw new Rejected("unauthorized", `${p.approverId} is not a configured approver`);
    let ok = false;
    try { ok = verify(null, Buffer.from(canonicalJson(p)), createPublicKey(approver.publicKeyPem), Buffer.from(String(s.signature), "base64")); } catch { ok = false; }
    if (!ok) throw new Rejected("unauthorized", "approval signature is invalid");
    if (p.simulated !== approver.simulated) throw new Rejected("unauthorized", "simulated flag does not match the approver");
    const now = this.db.clock.now();
    if (p.signedAt > now + 5 * MINUTE) throw new Rejected("unauthorized", "approval is dated in the future");
    if (p.expiresAt <= now || p.expiresAt - p.signedAt > 30 * DAY) throw new Rejected("expired", "approval has expired");
    return p;
  }

  record(signed: SignedApproval): Job {
    try {
      return this.db.tx(() => {
        const p = this.authenticate(signed);
        const job = this.wf.jobs.get(p.jobId);
        if (job.currentRevision !== p.revisionHash) throw new Rejected("stale_revision", "the approval is for a different revision than the current one");
        if (job.state !== "awaiting_approval") throw new Rejected("bad_state", `${job.id} is ${job.state}, not awaiting approval`);
        const { content } = this.wf.candidate(job.id, p.revisionHash);
        if (p.scope.site !== job.siteScope || p.scope.url !== content.canonical) throw new Rejected("out_of_scope", "approval scope does not match the candidate");
        if (p.decision === "approve" && !this.wf.qaPassed(job.id, p.revisionHash)) throw new Rejected("no_qa_pass", "this revision has no current QA PASS");
        if (this.db.get("SELECT 1 FROM approvals WHERE nonce = ?", p.nonce)) throw new Rejected("replayed", "this approval was already used");
        const id = newId("apr");
        this.db.run("INSERT INTO approvals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)", id, job.id, p.revisionHash, p.approverId, p.decision, JSON.stringify(p), signed.signature, p.simulated ? 1 : 0, p.signedAt, p.expiresAt, p.nonce);
        this.db.audit(`owner:${p.approverId}`, p.simulated ? "approval.simulated" : "approval.recorded", job.id, { revision: p.revisionHash, decision: p.decision, scope: p.scope });
        if (p.decision === "reject") return this.wf.requestRevision(job.id, `owner:${p.approverId}`, `owner rejected: ${redactText(p.reason ?? "no reason given")}`);
        this.wf.jobs.transition(job.id, "approved", `owner:${p.approverId}`, p.simulated ? "SIMULATED owner approval" : "owner approval");
        this.wf.jobs.enqueue(this.releaseSpec(job, p.revisionHash, id), "workflow", job.id);
        return this.wf.jobs.get(job.id);
      });
    } catch (e) {
      this.db.audit("approval-gate", "approval.refused", String(signed?.payload?.jobId ?? "unknown"), { error: errorText(e) });
      throw e;
    }
  }

  private releaseSpec(job: Job, revisionHash: string, approvalId: string): JobSpec {
    const w = this.wf.config.worker;
    return { type: "release", role: "release_runner", capabilityIds: ["190", "195", "199"], objective: `Release the approved revision of ${job.targetUrls.join(", ")}`, targetUrls: job.targetUrls, siteScope: job.siteScope, inputs: { candidateJobId: job.id, revisionHash }, evidenceSnapshotIds: [], acceptanceChecks: ["live page serves the approved revision", "canonical, index directive, links and CTA tracking verified"], allowedActions: ["read_data", "apply_release"], maxAttempts: w.maxAttempts, timeoutMs: w.jobTimeoutMs, budget: { maxUsd: 0, maxTurns: 1 }, dedupKey: `release:${job.id}:${revisionHash}:${approvalId}` };
  }
}
