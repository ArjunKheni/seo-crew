// Composition root: builds one instance of the system from configuration.
import { join } from "node:path";
import { createRequire } from "node:module";
import { resolvePath, type Config } from "./core/config.ts";
import { systemClock, type Clock } from "./core/util.ts";
import { Db } from "./db/db.ts";
import { JobStore } from "./jobs/store.ts";
import { Workflow } from "./workflow/workflow.ts";
import { Approvals } from "./workflow/approvals.ts";
import { ReleaseRunner } from "./release/runner.ts";
import { SimulatorTarget } from "./release/targets.ts";
import { WebsiteTarget } from "./release/website.ts";
import type { Design } from "./design/design.ts";
import { FixtureSite, LiveSite, type SiteAdapter } from "./adapters/site.ts";
import { FixtureAnalytics, Ga4Adapter, SearchConsoleAdapter, type AnalyticsAdapter } from "./adapters/analytics.ts";
import { adapterStatuses, type AdapterStatus } from "./adapters/status.ts";
import { Alerts } from "./adapters/alerts.ts";
import { Monitor } from "./analytics/monitor.ts";
import { opportunities, summarize, latestDataset } from "./analytics/summary.ts";
import { ToolBroker } from "./agents/broker.ts";
import { FixtureRuntime } from "./agents/fixture.ts";
import { ClaudeRuntime, loadSdkQuery } from "./agents/claude.ts";
import type { AgentRuntime } from "./agents/runtime.ts";
import { loadProduct, verifiedClaims } from "./agents/product.ts";
import { ModelGate } from "./pipeline/models.ts";
import { queueTechnicalReview } from "./pipeline/handlers.ts";
import type { Job } from "./core/types.ts";

export interface App {
  config: Config; db: Db; jobs: JobStore; wf: Workflow; approvals: Approvals; releases: ReleaseRunner;
  site: SiteAdapter; monitor: Monitor; analytics: AnalyticsAdapter[]; broker: ToolBroker; models: ModelGate;
  alerts: Alerts; statuses: () => AdapterStatus[]; dataDir: string; close: () => void;
}
export interface Overrides { clock?: Clock; runtime?: AgentRuntime | null; env?: NodeJS.ProcessEnv }

const sdkInstalled = () => { try { createRequire(import.meta.url).resolve("@anthropic-ai/claude-agent-sdk"); return true; } catch { return false; } };

export async function createApp(config: Config, o: Overrides = {}): Promise<App> {
  const env = o.env ?? process.env;
  const dataDir = resolvePath(config.dataDir);
  const db = new Db(join(dataDir, "seo-crew.sqlite"), o.clock ?? systemClock);
  const jobs = new JobStore(db, config.worker.backoffBaseMs);
  const wf = new Workflow(jobs, config);
  const approvals = new Approvals(wf);
  const fx = config.mode === "fixture";
  const fixtures = resolvePath(config.fixtures.dir);
  const hasSdk = sdkInstalled();
  const statuses = () => adapterStatuses(config, env, hasSdk);
  const live = (name: string) => statuses().find((s) => s.name === name)!.state === "live";

  const site: SiteAdapter = fx ? new FixtureSite(fixtures, config.site.url) : new LiveSite([config.site.url, ...config.site.mirrorUrls]);
  const a = config.analytics;
  const analytics: AnalyticsAdapter[] = fx
    ? [new FixtureAnalytics("search_console", fixtures), new FixtureAnalytics("ga4", fixtures)]
    : [
        ...(live("search_console") ? [new SearchConsoleAdapter(a.searchConsole.property, resolvePath(a.searchConsole.credentialsFile))] : []),
        ...(live("ga4") ? [new Ga4Adapter(a.ga4.propertyId, resolvePath(a.ga4.credentialsFile), a.ga4.ctaClickEvent)] : []),
      ];

  let runtime: AgentRuntime | null = null, why = "";
  if (o.runtime !== undefined) runtime = o.runtime;
  else if (fx) runtime = new FixtureRuntime(fixtures, { SITE: config.site.url, CTA_URL: config.site.ctaUrls[0] ?? "", NOW: new Date(db.clock.now()).toISOString() });
  else if (live("claude")) runtime = new ClaudeRuntime(config.liveModel.model, await loadSdkQuery(), () => env.ANTHROPIC_API_KEY);
  else why = `claude adapter disabled (${statuses().find((s) => s.name === "claude")!.detail})`;

  const monitor = new Monitor(wf, site, config);
  const w = config.release.website;
  const target = config.release.target === "simulator" ? new SimulatorTarget(join(dataDir, "sim-site"), (p) => site.fetch(config.site.url + p))
    : config.release.target === "website" && w ? new WebsiteTarget({ sourceDir: resolvePath(w.sourceDir), repoDir: resolvePath(w.repoDir), siteUrl: config.site.url, contentPrefix: config.site.contentPrefix, category: config.site.category, contentDir: w.contentDir, outputDir: w.outputDir, buildCommand: w.buildCommand, images: w.images, push: w.push, liveWaitMs: w.liveWaitSeconds * 1000,
        art: (revision) => { const r = db.get("SELECT content FROM artifacts WHERE kind = 'design' AND revision_hash = ? ORDER BY seq DESC LIMIT 1", revision); return r ? (JSON.parse(r.content) as Design).art : null; } })
    : null;
  const releases = new ReleaseRunner(wf, approvals, target);
  const alerts = new Alerts(dataDir, config.alerts.webhookUrlEnv);
  wf.onIncident = (i) => alerts.send(i, db.clock.now());

  const product = () => loadProduct(resolvePath(config.productEvidenceFile));
  const candidateInput = (job: Job) => (typeof job.inputs.candidateJobId === "string" ? wf.candidate(job.inputs.candidateJobId, String(job.inputs.revisionHash)).content : null);
  const briefId = (job: Job): string | null => {
    const own = job.inputs.briefJobId ?? (typeof job.inputs.candidateJobId === "string" ? jobs.get(job.inputs.candidateJobId).inputs.briefJobId : null);
    return typeof own === "string" ? own : null;
  };
  const openIncidents = () => db.all("SELECT kind, severity, detail FROM incidents WHERE resolved_at IS NULL ORDER BY opened_at DESC LIMIT 30");
  const releaseHistory = () => db.all("SELECT job_id, revision_hash, status, target, updated_at FROM releases ORDER BY updated_at DESC LIMIT 20");
  const broker = new ToolBroker(db, {
    opportunities: () => opportunities(db, config),
    analytics_summary: () => summarize(db, config),
    incidents: openIncidents,
    product_facts: () => { const p = product(); return { claims: [...verifiedClaims(p)].map(([id, c]) => ({ id, ...c })), sources: p.sources, note: p.note }; },
    search_evidence: () => ({ opportunities: opportunities(db, config), sources: summarize(db, config).sources }),
    site_inventory: async () => (await monitor.inventory()).map((p) => ({ path: p.path, title: p.title, excerpt: p.text.slice(0, 600) })),
    site_snapshot: async (job) => Promise.all(job.targetUrls.slice(0, 5).map(async (p) => { const r = await site.fetch(config.site.url + p); return { path: p, status: r.status, excerpt: r.body.slice(0, 3000) }; })),
    check_results: (job) => (typeof job.inputs.candidateJobId === "string" ? wf.artifact(job.inputs.candidateJobId, "technical", String(job.inputs.revisionHash))?.content ?? null : null),
    deployment_history: releaseHistory,
    brief: (job) => { const id = briefId(job); return id ? wf.artifact(id, "brief")?.content ?? null : null; },
    assets: () => product().assets,
    qa_feedback: (job) => {
      const last = wf.qaRecords(job.id).at(-1);
      const rejected = db.get("SELECT payload FROM approvals WHERE job_id = ? AND decision = 'reject' ORDER BY rowid DESC LIMIT 1", job.id);
      return [...(last?.checks.filter((c) => c.verdict !== "PASS") ?? []), ...(rejected ? [{ id: "owner-rejection", detail: JSON.parse(rejected.payload).reason ?? "" }] : [])];
    },
    approved_content: () => jobs.list({ state: "verified" }).filter((j) => j.type === "draft_page").map((j) => wf.candidate(j.id, j.currentRevision!).content),
    campaign_goals: (job) => job.inputs,
    analytics_datasets: () => [latestDataset(db, "search_console"), latestDataset(db, "ga4")],
    candidate: candidateInput,
  });

  return { config, db, jobs, wf, approvals, releases, site, monitor, analytics, broker, models: new ModelGate(db, config, runtime, why), alerts, statuses, dataDir, close: () => db.close() };
}

/** Operator edit of a candidate: voids earlier QA and approval, then re-checks. */
export function resubmitCandidate(app: App, jobId: string, content: unknown, operator: string): string {
  return app.db.tx(() => {
    const before = app.jobs.get(jobId);
    if (!["proposed", "qa_pending", "qa_passed", "awaiting_approval", "approved"].includes(before.state)) throw new Error(`cannot resubmit while ${before.state}`);
    const { hash, changed } = app.wf.submitRevision(jobId, content, operator);
    if (!changed) return hash;
    if (before.state !== "proposed") app.jobs.transition(jobId, "qa_pending", operator, "artifact changed: earlier QA and approval are void");
    queueTechnicalReview(app, app.jobs.get(jobId), hash);
    return hash;
  });
}
