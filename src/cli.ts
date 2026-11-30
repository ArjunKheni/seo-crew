#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { createApp, resubmitCandidate, type App } from "./app.ts";
import { loadConfig, resolvePath, type Config } from "./core/config.ts";
import { loadProduct, verifiedClaims } from "./agents/product.ts";
import { startDemo } from "./dashboard/demo.ts";
import { GitHubDashboard } from "./dashboard/github.ts";
import { startDashboard } from "./dashboard/server.ts";
import { audit } from "./setup/audit.ts";
import { init } from "./setup/init.ts";
import { arr, obj, parse, str } from "./core/schema.ts";
import { analyticsDatasetSchema, type State } from "./core/types.ts";
import { errorText, iso, redact } from "./core/util.ts";
import { loadCatalog, STATUSES } from "./agents/catalog.ts";
import { renderPage } from "./checks/render.ts";
import { storeDataset, summarize } from "./analytics/summary.ts";
import { Scheduler } from "./scheduler/scheduler.ts";
import { Worker } from "./worker/worker.ts";
import { approvalPayloadSchema, generateOwnerKey, signApproval } from "./workflow/approvals.ts";
import { serve } from "./service.ts";
import { spec } from "./pipeline/specs.ts";

const HELP = `seo-crew <command> [options]   (--config <file>; default $SEO_CREW_CONFIG, then config/config.local.json, then the offline sample)

Start     init [--url u --name n --description d --cta u]     connect your own project
          doctor                                              what is ready, what is missing
          audit [https://your-site] [--max-pages n] [--json]  read-only site check, no key
          dashboard [--demo] [--port n]                       live dashboard on this computer
          dashboard github [--watch]                          private dashboard in your GitHub account

Inspect   status | adapters | jobs [--state s] | job <id> | failures | incidents | evidence <jobId>
          qa <jobId> | approvals [jobId] | releases | history [--limit n] | analytics | show <jobId> [--html]
Run       tick | worker [--once|--drain] | service
Control   pause | resume | retry <jobId> | reconcile <candidateJobId>
          import-observations --file competitors.json   ([{url, observedAt, note}])
          research <topic> | resubmit <jobId> --file candidate.json
          import-analytics --file dataset.json
Owner     keygen --out <private-key-file>
          approve <jobId> --revision <hash> --approver <id> --key <file> [--yes]
          reject  <jobId> --revision <hash> --approver <id> --key <file> --reason <text> [--yes]
          Signing on another machine, so the key never touches this host:
            approval-draft <jobId> --revision <hash> --approver <id> > payload.json     (here)
            sign --file payload.json --key <file> > signed.json                         (owner's machine)
            submit-approval --file signed.json                                          (here)
Catalog   catalog [--role r]`;

const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: {
  config: { type: "string" }, state: { type: "string" }, limit: { type: "string" }, once: { type: "boolean" }, drain: { type: "boolean" },
  file: { type: "string" }, out: { type: "string" }, revision: { type: "string" }, approver: { type: "string" }, key: { type: "string" },
  reason: { type: "string" }, yes: { type: "boolean" }, html: { type: "boolean" }, role: { type: "string" }, help: { type: "boolean" },
  url: { type: "string" }, name: { type: "string" }, description: { type: "string" }, cta: { type: "string" }, id: { type: "string" },
  "max-pages": { type: "string" }, json: { type: "boolean" }, demo: { type: "boolean" }, watch: { type: "boolean" }, port: { type: "string" },
} });
const [command, arg] = positionals;
const print = (v: unknown) => console.log(JSON.stringify(redact(v), null, 2));
const need = (v: string | undefined, name: string): string => { if (!v) throw new Error(`${name} is required`); return v; };

async function decide(app: App, decision: "approve" | "reject") {
  const jobId = need(arg, "job id"), revision = need(opt.revision, "--revision"), approver = need(opt.approver, "--approver");
  const privateKey = readFileSync(need(opt.key, "--key"), "utf8");
  const payload = app.approvals.draft(jobId, approver, revision, decision, decision === "reject" ? need(opt.reason, "--reason") : undefined);
  console.log(`${payload.simulated ? "SIMULATED " : ""}${decision.toUpperCase()}\n  job      ${jobId}\n  revision ${revision}\n  publish  ${payload.scope.url}\n  expires  ${iso(payload.expiresAt)}\nReview the page first:  seo-crew show ${jobId} --html`);
  if (!opt.yes) {
    if (!process.stdin.isTTY) throw new Error("not an interactive terminal; pass --yes to confirm");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`Type the first 8 characters of the revision to ${decision}: `);
    rl.close();
    if (answer.trim() !== revision.slice(0, 8)) throw new Error("not confirmed");
  }
  print({ state: app.approvals.record(signApproval(payload, privateKey)).state });
}

async function dashboard() {
  const demo = opt.demo ? await startDemo() : null;
  const config = demo ? demo.app().config : loadConfig(opt.config);
  const app = demo ? null : await createApp(config);
  const server = await startDashboard(demo ? demo.app : () => app!, Number(opt.port ?? config.dashboard?.port ?? 8788));
  console.log(`${demo ? "DEMO: fictional product, scripted agents, simulated approval.\n" : ""}Dashboard (this computer only):  ${server.url}\nThe address contains its access token; do not share it. Stop with Ctrl-C.`);
  if (!demo) console.log("The dashboard shows and decides; `npm run service` runs the agents.");
  await new Promise<void>((resolve) => { for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => resolve()); });
  await server.stop(); await demo?.stop(); app?.close();
}

async function doctor(config: Config) {
  const app = await createApp(config);
  try {
    console.log(`Node ${process.versions.node}\nSite  ${config.site.name} ${config.site.url || "(no address)"}   mode: ${config.mode}\n`);
    for (const s of app.statuses()) console.log(`  ${s.state.padEnd(9)}${s.name.padEnd(16)}${s.detail}`);
    const claims = config.productEvidenceFile && existsSync(resolvePath(config.productEvidenceFile)) ? verifiedClaims(loadProduct(resolvePath(config.productEvidenceFile))).size : 0;
    console.log(`\n  verified product claims: ${claims}${claims ? "" : "  (writers need at least one: see config/evidence/)"}`);
    console.log(`  model jobs: ${app.models.blockedReason() ?? "schedulable"}`);
    console.log(`  autopilot: ${config.autopilot?.enabled ? `ON, up to ${config.autopilot.perDay} a day` : "off"}`);
    console.log(`  GitHub dashboard: ${config.dashboard?.github.enabled ? "on" : "off (npm run dashboard github)"}`);
  } finally { app.close(); }
}

async function main() {
  if (!command || opt.help) return console.log(HELP);
  if (command === "keygen") {
    const out = need(opt.out, "--out");
    if (existsSync(out)) throw new Error(`${out} already exists`);
    const k = generateOwnerKey();
    writeFileSync(out, k.privateKeyPem, { mode: 0o600, flag: "wx" });
    return console.log(`Private key written to ${out} (keep it outside this project and off the agent host).\nAdd this to "approvers" in your config:\n${JSON.stringify({ id: "owner", publicKeyPem: k.publicKeyPem, simulated: false }, null, 2)}`);
  }
  if (command === "sign") {
    const payload = parse(approvalPayloadSchema, JSON.parse(readFileSync(need(opt.file, "--file"), "utf8")), "approval");
    console.error(`${payload.simulated ? "SIMULATED " : ""}${payload.decision.toUpperCase()} revision ${payload.revisionHash}\n  publish ${payload.scope.url}\n  expires ${iso(payload.expiresAt)}`);
    return console.log(JSON.stringify(signApproval(payload, readFileSync(need(opt.key, "--key"), "utf8")), null, 2));
  }
  if (command === "catalog") {
    const skills = loadCatalog().filter((s) => !opt.role || s.owner === opt.role);
    for (const s of skills) console.log(`${s.id}  ${s.owner.padEnd(14)} ${s.status.padEnd(17)} ${s.name}`);
    return console.log(`${skills.length} skills; ${STATUSES.map((x) => `${skills.filter((s) => s.status === x).length} ${x}`).join(", ")}`);
  }
  if (command === "init") return init(opt);
  if (command === "audit") { process.exitCode = await audit(arg, { config: opt.config, maxPages: opt["max-pages"] ? Number(opt["max-pages"]) : undefined, json: opt.json }); return; }
  if (command === "dashboard" && arg !== "github") return await dashboard();
  const config = loadConfig(opt.config);
  if (command === "doctor") return await doctor(config);
  if (command === "service") return serve(config);
  const app = await createApp(config);
  const { db, jobs, wf } = app;
  try {
    switch (command) {
      case "dashboard": {
        const mirror = new GitHubDashboard(app);
        if (!opt.watch) return print(await mirror.sync());
        const every = (config.dashboard?.github.intervalSeconds ?? 300) * 1000;
        console.log(`Syncing every ${every / 1000}s. Stop with Ctrl-C.`);
        return await mirror.watch(every, console.log, (ms) => new Promise((r) => setTimeout(() => r(true), ms)));
      }
      case "status": return print({ mode: config.mode, paused: db.paused, lastTick: db.setting("last_tick") ?? null, jobs: db.all("SELECT state, count(*) n FROM jobs GROUP BY state"), openIncidents: db.get("SELECT count(*) n FROM incidents WHERE resolved_at IS NULL")!.n, modelJobs: app.models.blockedReason() ?? "schedulable", modelSpendUsd: app.models.spent(), adapters: app.statuses() });
      case "adapters": return print(app.statuses());
      case "jobs": return console.table(jobs.list({ state: opt.state as State | undefined }).map((j) => ({ id: j.id, type: j.type, state: j.state, attempts: j.attemptCount, revisions: j.revisionCount, target: j.targetUrls.join(" ").slice(0, 50), revision: j.currentRevision?.slice(0, 12) ?? "" })));
      case "job": { const j = jobs.get(need(arg, "job id")); return print({ ...j, leaseToken: j.leaseToken ? "[held]" : null, events: db.all("SELECT from_state, to_state, actor, reason, at FROM job_events WHERE job_id = ? ORDER BY seq", j.id) }); }
      case "failures": return print(db.all("SELECT * FROM failures ORDER BY seq DESC LIMIT ?", Number(opt.limit ?? 50)));
      case "incidents": return print(db.all("SELECT * FROM incidents ORDER BY opened_at DESC LIMIT ?", Number(opt.limit ?? 50)));
      case "evidence": return print(db.all("SELECT * FROM evidence WHERE job_id = ?", need(arg, "job id")));
      case "qa": return print(wf.qaRecords(need(arg, "job id")));
      case "approvals": return print(db.all("SELECT id, job_id, revision_hash, approver_id, decision, simulated, signed_at, expires_at, superseded, payload FROM approvals WHERE (? IS NULL OR job_id = ?)", arg ?? null, arg ?? null));
      case "releases": return print(db.all("SELECT id, job_id, revision_hash, status, target, deployment_id, attempts, checks, updated_at FROM releases"));
      case "history": return print(db.all("SELECT * FROM audit ORDER BY seq DESC LIMIT ?", Number(opt.limit ?? 50)).reverse());
      case "analytics": return print(summarize(db, config));
      case "show": { const j = jobs.get(need(arg, "job id")); const c = wf.candidate(j.id, need(opt.revision ?? j.currentRevision ?? undefined, "revision")); return opt.html ? console.log(renderPage(c.content, opt.revision ?? j.currentRevision!)) : print({ revision: opt.revision ?? j.currentRevision, candidate: c.content }); }
      case "tick": return print({ created: new Scheduler(app).tick() });
      case "worker": {
        const w = new Worker(app);
        if (opt.once) return print((await w.runOne())?.state ?? "idle");
        if (opt.drain) return print({ ran: await w.drain() });
        for (;;) if (!(await w.runOne())) await new Promise((r) => setTimeout(r, config.worker.pollMs));
      }
      case "pause": db.setSetting("paused", "1"); db.audit("operator", "system.paused", config.site.id); return print({ paused: true });
      case "resume": db.setSetting("paused", "0"); db.audit("operator", "system.resumed", config.site.id); return print({ paused: false });
      case "retry": return print({ state: jobs.retry(need(arg, "job id"), "operator").state });
      case "reconcile": { const j = jobs.get(need(arg, "candidate job id")); return print(await app.releases.run(j.id, need(j.currentRevision ?? undefined, "revision"), config.worker.jobTimeoutMs)); }
      case "research": { const topic = need(positionals.slice(1).join(" "), "topic"); const why = app.models.blockedReason(); if (why) throw new Error(`model jobs are not schedulable: ${why}`); const r = jobs.enqueue(spec(config, "research_brief", { objective: `Research the topic "${topic}" and write a brief`, inputs: { topic }, dedupKey: `${config.site.id}:research_brief:${topic.toLowerCase().replace(/[^a-z0-9]+/g, "-")}:manual:${iso(db.clock.now()).slice(0, 10)}` }), "operator"); return print({ job: r.job.id, created: r.created }); }
      case "resubmit": return print({ revision: resubmitCandidate(app, need(arg, "job id"), JSON.parse(readFileSync(need(opt.file, "--file"), "utf8")), "operator") });
      case "import-analytics": { storeDataset(db, parse(analyticsDatasetSchema, JSON.parse(readFileSync(need(opt.file, "--file"), "utf8")), "dataset")); return print(summarize(db, config).sources); }
      case "approve": return await decide(app, "approve");
      case "reject": return await decide(app, "reject");
      case "approval-draft": return console.log(JSON.stringify(app.approvals.draft(need(arg, "job id"), need(opt.approver, "--approver"), need(opt.revision, "--revision"), "approve"), null, 2));
      case "submit-approval": return print({ state: app.approvals.record(JSON.parse(readFileSync(need(opt.file, "--file"), "utf8"))).state });
      case "import-observations": {
        const rows = parse(arr(obj({ url: str({ min: 8, max: 500 }), observedAt: str({ min: 10, max: 40 }), note: str({ min: 3, max: 2000 }) }), { min: 1 }), JSON.parse(readFileSync(need(opt.file, "--file"), "utf8")), "observations");
        db.tx(() => { for (const r of rows) db.run("INSERT INTO observations (kind, target, ok, data, at) VALUES ('competitor', ?, 1, ?, ?)", r.url, JSON.stringify(r), db.clock.now()); db.audit("operator", "observations.imported", "competitor", { count: rows.length }); });
        return print({ imported: rows.length });
      }
      default: throw new Error(`unknown command "${command}"\n${HELP}`);
    }
  } finally { app.close(); }
}
main().catch((e) => { console.error(errorText(e)); process.exitCode = 1; });
