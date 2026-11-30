// The always-on process: scheduler, worker and a local health endpoint.
import { createServer } from "node:http";
import { createApp, type App } from "./app.ts";
import { GitHubDashboard } from "./dashboard/github.ts";
import type { Config } from "./core/config.ts";
import { errorText, iso } from "./core/util.ts";
import { autopilotTick } from "./autopilot/autopilot.ts";
import { Scheduler } from "./scheduler/scheduler.ts";
import { Worker } from "./worker/worker.ts";

export interface Service { app: App; port: number; stop: () => Promise<void> }

export async function startService(config: Config, log: (line: string) => void = console.log): Promise<Service> {
  const app = await createApp(config);
  const scheduler = new Scheduler(app);
  let stopping = false, loopBeat = Date.now(), lastError: string | null = null;
  const sleepers = new Set<() => void>();
  const sleep = (ms: number) => new Promise<void>((resolve) => { const done = () => { clearTimeout(t); sleepers.delete(done); resolve(); }; const t = setTimeout(done, ms); sleepers.add(done); });

  const loop = async () => {
    const worker = new Worker(app);
    // claim() enforces the global limit, so extra loops are safe.
    while (!stopping) {
      loopBeat = Date.now();
      try {
        scheduler.tick();
        const auto = autopilotTick(app);
        for (const id of auto.published) log(`${iso(Date.now())} autopilot approved ${id}`);
        const job = await worker.runOne();
        if (job) { log(`${iso(Date.now())} ${job.type} ${job.id} → ${job.state}`); continue; }
        lastError = null;
      } catch (e) { lastError = errorText(e); log(`${iso(Date.now())} loop error: ${lastError}`); }
      await sleep(config.worker.pollMs);
    }
  };

  const health = createServer((req, res) => {
    if (req.method !== "GET" || req.url !== "/healthz") { res.writeHead(404).end(); return; }
    try {
      const stalled = Date.now() - loopBeat > config.worker.jobTimeoutMs + config.worker.pollMs * 3 + 5000;
      const body = { ok: !stalled && !lastError, mode: config.mode, paused: app.db.paused, lastTick: app.db.setting("last_tick") ?? null, loopAgeMs: Date.now() - loopBeat, lastError, jobs: app.db.all("SELECT state, count(*) n FROM jobs GROUP BY state"), openIncidents: app.db.get("SELECT count(*) n FROM incidents WHERE resolved_at IS NULL")!.n, modelJobs: app.models.blockedReason() ?? "schedulable", adapters: app.statuses() };
      res.writeHead(body.ok ? 200 : 503, { "content-type": "application/json" }).end(JSON.stringify(body));
    } catch (e) { res.writeHead(503).end(errorText(e)); }
  });
  await new Promise<void>((resolve, reject) => { health.once("error", reject); health.listen(config.health.port, config.health.host, resolve); });
  const address = health.address();
  const port = typeof address === "object" && address ? address.port : config.health.port;
  log(`seo-crew service: ${config.mode} mode, health http://${config.health.host}:${port}/healthz`);
  const github = config.dashboard?.github;
  const mirror = github?.enabled ? new GitHubDashboard(app).watch(github.intervalSeconds * 1000, (l) => log(`${iso(Date.now())} ${l}`), async (ms) => { if (!stopping) await sleep(ms); return !stopping; }) : null;
  for (const s of app.statuses()) log(`  ${s.name}: ${s.state} (${s.detail})`);
  const running = Promise.all(Array.from({ length: config.worker.concurrency }, loop));
  return { app, port, stop: async () => { stopping = true; for (const wake of sleepers) wake(); await running; await mirror; await new Promise((r) => health.close(r)); app.close(); } };
}

/** Runs until SIGINT or SIGTERM. A job interrupted by a hard kill is recovered when its lease expires. */
export async function serve(config: Config): Promise<void> {
  const service = await startService(config);
  await new Promise<void>((resolve) => { for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => resolve()); });
  console.log("stopping after the current job");
  const force = setTimeout(() => process.exit(0), 20_000); force.unref();
  await service.stop();
}
