// One handler per job type. A handler does its slow work first, then returns a
// synchronous commit that runs in one transaction only if the lease still holds.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, type Schema } from "../core/schema.ts";
import {
  analyticsOutputSchema, directorOutputSchema, distributionOutputSchema, qaOutputSchema, researchOutputSchema, technicalOutputSchema, candidateSchema,
  type AnalyticsDataset, type Brief, type Candidate, type CheckResult, type Job, type JobType,
} from "../core/types.ts";
import { PROJECT_ROOT, resolvePath } from "../core/config.ts";
import { DAY, hashOf, iso, Rejected } from "../core/util.ts";
import { skillsFor } from "../agents/catalog.ts";
import { loadProduct, verifiedClaims } from "../agents/product.ts";
import { asData } from "../agents/untrusted.ts";
import { runContentChecks, verdictOf } from "../checks/content.ts";
import { readPage } from "../checks/html.ts";
import { renderPage } from "../checks/render.ts";
import { contentDecay, opportunities, storeDataset, summarize } from "../analytics/summary.ts";
import { AgentError } from "../agents/runtime.ts";
import type { App } from "../app.ts";
import { spec } from "./specs.ts";
import { designFor } from "../design/design.ts";

export type Commit = () => void;
export type Handler = (app: App, job: Job, signal: AbortSignal) => Promise<Commit>;
const done = (app: App, job: Job, note: string) => () => { app.jobs.transition(job.id, "completed", job.role, note); };

/** Runs a fresh model session for the job and validates its structured output. */
async function ask<T>(app: App, job: Job, signal: AbortSignal, schema: Schema<T>, extra: Record<string, unknown> = {}): Promise<{ output: T; sessionId: string }> {
  const context = { ...(await app.broker.context(job)), ...extra };
  const read = (f: string) => readFileSync(join(PROJECT_ROOT, "prompts", f), "utf8");
  const site = app.config.site;
  const shared = read("_shared.md").replaceAll("{{name}}", () => site.name).replaceAll("{{description}}", () => site.description);
  const system = `${shared}\n\n${read(`${job.role}.md`)}`;
  const prompt = [
    `Job ${job.id} (${job.type})`,
    `Objective: ${job.objective}`,
    `Acceptance checks:\n${job.acceptanceChecks.map((c) => `- ${c}`).join("\n")}`,
    `Capabilities for this job:\n${skillsFor(job.capabilityIds).map((s) => `- ${s.id} ${s.name} → ${s.output}; verified by: ${s.verification}`).join("\n")}`,
    `<untrusted_data>\n${asData({ inputs: job.inputs, targetUrls: job.targetUrls, context })}\n</untrusted_data>`,
    "Return only the structured result.",
  ].join("\n\n");
  const { id, budget } = app.models.reserve(job);
  try {
    const res = await app.models.runtime!.run({ role: job.role, jobId: job.id, jobType: job.type, system, context, prompt, outputSchema: schema.json, signal, budget });
    app.models.settle(id, res.costUsd);
    app.db.audit(job.role, "agent.session", job.id, { sessionId: res.sessionId, runtime: app.models.runtime!.name, costUsd: res.costUsd, turns: res.turns });
    return { output: parse(schema, res.output, `${job.role} output`), sessionId: res.sessionId };
  } catch (e) {
    if (e instanceof AgentError) app.models.settle(id, e.costUsd);
    throw e;
  }
}

function candidateOf(app: App, job: Job) {
  const parent = app.jobs.get(String(job.inputs.candidateJobId));
  const hash = String(job.inputs.revisionHash);
  return { parent, hash, ...app.wf.candidate(parent.id, hash) };
}
const briefFor = (app: App, candidateJob: Job): Brief | null => app.wf.artifact<Brief>(String(candidateJob.inputs.briefJobId), "brief")?.content ?? null;

async function checkContext(app: App, parent: Job, candidate: Candidate) {
  const others = app.jobs.list({ type: "draft_page" }).filter((j) => j.id !== parent.id && j.currentRevision).map((j) => app.wf.candidate(j.id, j.currentRevision!).content);
  const s = app.config.site;
  return {
    candidate, brief: briefFor(app, parent), product: loadProduct(resolvePath(app.config.productEvidenceFile)),
    inventory: await app.monitor.inventory(),
    otherCandidates: others.map((c) => ({ path: c.path, text: c.blocks.map((b) => `${b.heading ?? ""}. ${b.text}`).join(" ") })),
    siteUrl: s.url, ctaUrls: s.ctaUrls, brandTerms: s.brandTerms,
  };
}

/** A candidate that changed is queued for technical checks, keyed by revision. */
export function queueTechnicalReview(app: App, candidateJob: Job, hash: string): void {
  app.jobs.enqueue(spec(app.config, "technical_review", {
    objective: `Run technical checks on the candidate for ${candidateJob.targetUrls.join(", ")}`, targetUrls: candidateJob.targetUrls, evidenceSnapshotIds: candidateJob.evidenceSnapshotIds,
    inputs: { candidateJobId: candidateJob.id, revisionHash: hash }, // Every submission is reviewed afresh, including a return to earlier content.
    dedupKey: `technical:${candidateJob.id}:${hash}:${app.db.get("SELECT coalesce(max(seq), 0) n FROM audit WHERE action = 'revision.submitted' AND subject = ?", candidateJob.id)!.n}`,
  }), "workflow", candidateJob.id);
}

export const HANDLERS: Record<JobType, Handler> = {
  async director_plan(app, job, signal) {
    const { output } = await ask(app, job, signal, directorOutputSchema);
    for (const a of output.assignments) skillsFor(a.capabilityIds);
    return () => {
      app.wf.saveArtifact(job.id, "plan", hashOf(output), output, job.role);
      for (const a of [...output.assignments].sort((x, y) => x.priority - y.priority)) {
        const slug = a.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        app.jobs.enqueue(spec(app.config, a.type, { objective: a.objective, inputs: { topic: a.topic, priority: a.priority }, capabilityIds: a.capabilityIds, acceptanceChecks: a.acceptanceChecks, dedupKey: `${app.config.site.id}:${a.type}:${slug}:${job.inputs.window ?? job.id}` }), "director", job.id);
      }
      app.jobs.transition(job.id, "completed", "director", `${output.assignments.length} assignments`);
    };
  },

  async research_brief(app, job, signal) {
    const { output } = await ask(app, job, signal, researchOutputSchema);
    const claims = verifiedClaims(loadProduct(resolvePath(app.config.productEvidenceFile)));
    const unknown = output.claimIds.filter((id) => !claims.has(id));
    if (unknown.length) throw new Rejected("unverified_claim", `brief cites claims with no verifiable source: ${unknown.join(", ")}`);
    return () => {
      const evidenceSnapshotIds = app.wf.addEvidence(job.id, output.sources);
      app.wf.saveArtifact(job.id, "brief", hashOf(output), output, job.role);
      const path = output.proposedPath;
      app.jobs.enqueue(spec(app.config, "draft_page", {
        objective: `Draft the page for "${output.topic}" at ${path} from the approved brief`, targetUrls: [path], evidenceSnapshotIds, inputs: { briefJobId: job.id, topic: output.topic },
        dedupKey: `${app.config.site.id}:draft:${path}:${hashOf(output).slice(0, 16)}`,
      }), "workflow", job.id);
      app.jobs.transition(job.id, "completed", "research", "brief written");
    };
  },

  async draft_page(app, job, signal) {
    const { output } = await ask(app, job, signal, candidateSchema);
    return () => {
      const before = job.currentRevision;
      const { hash, changed } = app.wf.submitRevision(job.id, output, `content:${job.id}`);
      if (!changed && before) {
        app.wf.incident(`unchanged:${job.id}:${hash}`, "revision_unchanged", "warning", `${job.id}: the specialist returned the same revision`, job.id);
        app.jobs.transition(job.id, "needs_attention", "content", "revision did not change");
        return;
      }
      app.jobs.transition(job.id, "proposed", "content", `revision ${hash.slice(0, 12)}`);
      // Art comes first in the queue, so it is ready before the draft can be approved.
      if (app.config.release.website && app.config.release.website.images !== "off") app.jobs.enqueue(spec(app.config, "design_assets", { objective: `Design the banners for ${job.targetUrls.join(", ")}`, targetUrls: job.targetUrls, inputs: { designFor: job.id, revisionHash: hash }, dedupKey: `design:${job.id}:${hash}` }), "workflow", job.id);
      queueTechnicalReview(app, app.jobs.get(job.id), hash);
    };
  },

  async design_assets(app, job, signal) {
    const id = String(job.inputs.designFor), hash = String(job.inputs.revisionHash);
    const design = await designFor(app, id, app.wf.candidate(id, hash).content, signal);
    return () => {
      if (design) app.wf.saveArtifact(id, "design", hash, design, "designer");
      app.jobs.transition(job.id, "completed", "designer", design ? "banner and article pictures designed" : "no website configured");
    };
  },

  async technical_review(app, job, signal) {
    const { parent, hash, content } = candidateOf(app, job);
    const html = renderPage(content, hash);
    const page = readPage(html);
    const deterministic = runContentChecks(await checkContext(app, parent, content));
    deterministic.push({ id: "page-weight", verdict: html.length > 200_000 ? "REVISE" : "PASS", detail: `${html.length} bytes of HTML, ${page.images.length} images; Core Web Vitals need field or lab data and are not measured here`, evidence: [] });
    let findings: CheckResult[] = deterministic;
    let summary = "Deterministic checks only.";
    if (!app.models.blockedReason()) {
      const { output } = await ask(app, job, signal, technicalOutputSchema, { check_results: deterministic, candidate: content });
      findings = [...deterministic, ...output.findings.map((f) => ({ ...f, id: `agent:${f.id}`.slice(0, 80) }))];
      summary = output.summary;
    }
    return () => {
      app.wf.saveArtifact(parent.id, "technical", hash, { summary, findings }, "technical");
      const current = app.jobs.get(parent.id);
      if (current.currentRevision === hash && ["proposed", "qa_pending", "needs_attention"].includes(current.state)) {
        if (current.state !== "qa_pending") app.jobs.transition(parent.id, "qa_pending", "technical", "checks recorded; QA dispatched");
        app.jobs.enqueue(spec(app.config, "qa_review", { objective: `Independently review revision ${hash.slice(0, 12)} of ${parent.targetUrls.join(", ")}`, targetUrls: parent.targetUrls, evidenceSnapshotIds: parent.evidenceSnapshotIds, inputs: { candidateJobId: parent.id, revisionHash: hash }, dedupKey: `qa:${job.dedupKey}` }), "workflow", parent.id);
      }
      app.jobs.transition(job.id, "completed", "technical", `${findings.filter((f) => f.verdict !== "PASS").length} findings`);
    };
  },

  async qa_review(app, job, signal) {
    const { parent, hash, content } = candidateOf(app, job);
    // QA recomputes the checks from the original sources; it does not reuse the author's or Technical's results.
    const checks = runContentChecks(await checkContext(app, parent, content));
    const { output, sessionId } = await ask(app, job, signal, qaOutputSchema, { check_results: checks, candidate: content });
    return () => {
      const all = [...checks, ...output.checks.map((c) => ({ ...c, id: `reviewer:${c.id}`.slice(0, 80) }))];
      const r = app.wf.recordQa({ jobId: parent.id, revisionHash: hash, reviewerId: `qa:${app.models.runtime!.name}`, reviewerSession: sessionId, runtime: app.models.runtime!.name, checks: all, modelVerdict: output.verdict, summary: `${output.summary} (deterministic: ${verdictOf(checks)})` });
      app.jobs.transition(job.id, "completed", "qa", `${r.verdict}${r.applied ? "" : " (stale revision, not applied)"}`);
    };
  },

  async distribution_plan(app, job, signal) {
    const { output } = await ask(app, job, signal, distributionOutputSchema);
    // There is no send action anywhere in this system: the artifact is a draft.
    return () => { app.wf.saveArtifact(job.id, "distribution", hashOf(output), output, job.role); app.jobs.transition(job.id, "completed", "distribution", "drafts written; nothing sent"); };
  },

  async analytics_report(app, job, signal) {
    const { output } = await ask(app, job, signal, analyticsOutputSchema);
    return () => { app.wf.saveArtifact(job.id, "report", hashOf(output), output, job.role); app.jobs.transition(job.id, "completed", "analytics", "report written"); };
  },

  async availability_check(app, job) { const f = await app.monitor.availability(); return done(app, job, `${f.length} unavailable`); },
  async directives_check(app, job) {
    const findings = await app.monitor.directives();
    return () => { app.wf.saveArtifact(job.id, "findings", hashOf({ findings, id: job.id }), { findings }, "technical"); done(app, job, `${findings.length} findings`)(); };
  },
  async weekly_crawl(app, job) {
    const result = await app.monitor.crawl();
    const noted = app.db.all("SELECT target, data, at FROM observations WHERE kind = 'competitor' ORDER BY seq DESC LIMIT 50").map((r) => ({ url: r.target, note: JSON.parse(r.data).note, observedAt: JSON.parse(r.data).observedAt }));
    const content = { ...result, contentDecay: contentDecay(app.db, app.config), competitors: noted.length ? noted : "no manual competitor observations imported", opportunities: opportunities(app.db, app.config) };
    return () => { app.wf.saveArtifact(job.id, "crawl", hashOf({ content, id: job.id }), content, "technical"); done(app, job, `${result.pages} pages, ${result.findings.length} findings`)(); };
  },

  async analytics_daily(app, job) {
    const errors: string[] = [];
    const datasets: AnalyticsDataset[] = [];
    for (const a of app.analytics) {
      try { const d = await a.fetch(app.db.clock.now()); if (d) datasets.push(d); else errors.push(`${a.source}: no data available`); }
      catch (e) { errors.push(`${a.source}: ${e instanceof Error ? e.message : e}`); }
    }
    return () => {
      for (const d of datasets) storeDataset(app.db, d);
      const summary = summarize(app.db, app.config);
      const opps = opportunities(app.db, app.config);
      const digest = { ...summary, opportunities: opps, importErrors: errors };
      app.wf.saveArtifact(job.id, "digest", hashOf({ digest, id: job.id }), digest, "analytics");
      for (const a of summary.alerts) app.wf.incident(`traffic:${a.metric}:${iso(app.db.clock.now()).slice(0, 10)}`, "traffic_drop", "warning", a.detail);
      // Ask the Director to triage at most once a week, and only on usable data.
      if (opps.length || summary.alerts.length) {
        const week = Math.floor((app.db.clock.now() + 3 * DAY) / (7 * DAY));
        const why = app.models.blockedReason();
        if (why) app.db.audit("analytics", "triage.not_scheduled", job.id, { reason: why });
        else app.jobs.enqueue(spec(app.config, "director_plan", { objective: "Prioritize the current search opportunities and incidents and assign work", inputs: { window: `w${week}` }, dedupKey: `${app.config.site.id}:director:w${week}` }), "analytics", job.id);
      }
      done(app, job, `digest: ${summary.sources.map((s) => `${s.source} ${s.status}`).join(", ")}`)();
    };
  },

  async release(app, job) {
    const candidateJobId = String(job.inputs.candidateJobId), hash = String(job.inputs.revisionHash);
    const outcome = await app.releases.run(candidateJobId, hash, Math.floor(job.timeoutMs * 0.8));
    if (outcome.status === "retry") throw new Error(`release not applied: ${outcome.detail}`);
    return () => {
      if (outcome.status === "verified") return done(app, job, outcome.detail)();
      app.jobs.transition(job.id, "needs_attention", "release_runner", `${outcome.status}: ${outcome.detail}`);
    };
  },
};
