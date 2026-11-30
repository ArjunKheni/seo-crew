import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { createApp, type App, type Overrides } from "../src/app.ts";
import { loadConfig, type Config } from "../src/core/config.ts";
import type { Candidate } from "../src/core/types.ts";
import { ManualClock, Rejected } from "../src/core/util.ts";
import { FixtureRuntime } from "../src/agents/fixture.ts";
import { SimulatorTarget } from "../src/release/targets.ts";
import { FixtureSite } from "../src/adapters/site.ts";
import { spec } from "../src/pipeline/specs.ts";
import { Worker } from "../src/worker/worker.ts";
import { generateOwnerKey, signApproval, type ApprovalPayload } from "../src/workflow/approvals.ts";

// Tests never reach the network.
globalThis.fetch = () => { throw new Error("tests must not use the network"); };

export const NOW = "2026-11-30T12:00:00Z";
export const owner = generateOwnerKey();
const cleanups: (() => void)[] = [];
after(() => { for (const c of cleanups.splice(0).reverse()) c(); });

export function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "seo-crew-test-"));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
}
export function testConfig(patch: (c: Config) => void = () => {}): Config {
  const c = structuredClone(loadConfig("config/config.fixture.json"));
  c.dataDir = tempDir();
  c.approvers = [{ id: "test-owner", publicKeyPem: owner.publicKeyPem, simulated: true }];
  patch(c);
  return c;
}
export async function makeApp(o: Overrides & { config?: Config } = {}) {
  const clock = (o.clock as ManualClock) ?? new ManualClock(NOW);
  const app = await createApp(o.config ?? testConfig(), { ...o, clock });
  cleanups.push(() => { try { app.close(); } catch { /* already closed */ } });
  return {
    app, clock, worker: new Worker(app, "w1"),
    runtime: app.models.runtime as FixtureRuntime,
    target: app.releases.target as SimulatorTarget,
    site: app.site as FixtureSite,
  };
}
export type Rig = Awaited<ReturnType<typeof makeApp>>;

export function startResearch(app: App, key = "t1") {
  return app.jobs.enqueue(spec(app.config, "research_brief", { objective: "Research the Plant care reminders topic", inputs: { topic: "Plant care reminders" }, dedupKey: `test:research:${key}` }), "test").job;
}
export const candidateOf = (app: App) => app.jobs.list({ type: "draft_page" })[0]!;
/** Runs the fixture pipeline up to the owner gate. */
export async function toAwaitingApproval(rig: Rig) {
  startResearch(rig.app);
  await rig.worker.drain();
  const c = candidateOf(rig.app);
  assert.equal(c.state, "awaiting_approval");
  return c;
}
export function sign(app: App, jobId: string, o: { revision?: string; key?: string; patch?: Partial<ApprovalPayload>; decision?: "approve" | "reject" } = {}) {
  const payload = app.approvals.draft(jobId, "test-owner", o.revision ?? app.jobs.get(jobId).currentRevision!, o.decision ?? "approve", o.decision === "reject" ? "needs a clearer example" : undefined);
  return signApproval({ ...payload, ...o.patch }, o.key ?? owner.privateKeyPem);
}
export const currentPage = (app: App, jobId: string): Candidate => structuredClone(app.wf.candidate(jobId, app.jobs.get(jobId).currentRevision!).content);
export const edited = (c: Candidate, text = " Check the forecast again before you leave."): Candidate => { c.blocks[0]!.text += text; return c; };
export const rejects = (code: string) => (e: unknown) => e instanceof Rejected && e.code === code;
export const count = (app: App, table: string, where = "1") => app.db.get(`SELECT count(*) n FROM ${table} WHERE ${where}`)!.n as number;
