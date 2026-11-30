// A watchable demo: the real queue, gates and approval signature with scripted
// agents, slowed down so each job can be seen. Nothing leaves this computer.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createApp, type App } from "../app.ts";
import { loadConfig, resolvePath } from "../core/config.ts";
import type { Clock } from "../core/util.ts";
import { Scheduler } from "../scheduler/scheduler.ts";
import { spec } from "../pipeline/specs.ts";
import { rehearsalRelease, starterSiteInstalled } from "../setup/rehearsal.ts";
import { Worker } from "../worker/worker.ts";
import { generateOwnerKey } from "../workflow/approvals.ts";

export async function startDemo(o: { dataDir?: string; paceMs?: number } = {}): Promise<{ app: () => App; stop: () => Promise<void> }> {
  const dataDir = o.dataDir ?? "data/dashboard-demo", paceMs = o.paceMs ?? 2600;
  const sleepers = new Set<() => void>();
  let stopping = false;
  const sleep = (ms: number) => new Promise<void>((resolve) => { const done = () => { clearTimeout(t); sleepers.delete(done); resolve(); }; const t = setTimeout(done, ms); sleepers.add(done); });

  const make = async () => {
    const dir = resolvePath(dataDir);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const key = generateOwnerKey(), keyFile = join(dir, "simulated-owner.pem");
    writeFileSync(keyFile, key.privateKeyPem, { mode: 0o600 });
    const base = loadConfig("config/config.fixture.json");
    // With the starter site installed the demo also designs banners and builds the post.
    const release = starterSiteInstalled() ? rehearsalRelease(dir).release : base.release;
    const config = { ...base, release, dataDir, approvers: [{ id: "demo-owner", publicKeyPem: key.publicKeyPem, simulated: true }], dashboard: { ...base.dashboard!, approverId: "demo-owner", keyFile } };
    // Time moves normally but starts on the day the sample analytics were made, so they stay fresh.
    const started = Date.now(), clock: Clock = { now: () => Date.parse("2026-11-30T12:00:00Z") + (Date.now() - started) };
    const app = await createApp(config, { clock });
    const scheduler = new Scheduler(app);
    scheduler.tick();
    app.jobs.enqueue(spec(app.config, "distribution_plan", { objective: "Draft promotion ideas for approved pages", dedupKey: "demo:distribution" }), "demo");
    return app;
  };
  let app = await make();
  const loop = (async () => {
    let idleSince = 0;
    while (!stopping) {
      const worker = new Worker(app, "demo-worker");
      worker.pace = () => sleep(paceMs);
      if (await worker.runOne()) { idleSince = 0; continue; }
      const waiting = app.jobs.list({ state: "awaiting_approval" }).length;
      idleSince ||= Date.now();
      // Start over a little while after the visitor has decided.
      if (!waiting && Date.now() - idleSince > 20_000 && !stopping) { app.close(); app = await make(); idleSince = 0; }
      await sleep(400);
    }
  })();
  return { app: () => app, stop: async () => { stopping = true; for (const wake of sleepers) wake(); await loop; app.close(); } };
}
