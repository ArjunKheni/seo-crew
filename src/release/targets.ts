import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Candidate } from "../core/types.ts";
import { newId } from "../core/util.ts";

export interface LivePage { status: number; headers: Record<string, string>; body: string }
export interface Deployment { deploymentId: string; previous: { body: string | null } }
export type Lookup = ({ status: "applied" } & Deployment) | { status: "absent" } | { status: "unknown" };

/**
 * The integration point for production. `lookup` must answer "absent" only when
 * the deployment system is certain nothing is applied or still in progress.
 */
export interface ReleaseTarget {
  name: string;
  acceptsSimulatedApprovals: boolean;
  apply(req: { idempotencyKey: string; path: string; revisionHash: string; html: string; candidate?: Candidate }, signal: AbortSignal): Promise<Deployment>;
  lookup(idempotencyKey: string): Promise<Lookup>;
  fetchLive(path: string): Promise<LivePage>;
}

export interface Faults { failBeforeApply?: boolean; failAfterApply?: boolean; hangAfterApply?: boolean; lookupUnknown?: boolean; corruptLive?: boolean }

/** Publishes into a local folder. It reaches no network and changes no website. */
export class SimulatorTarget implements ReleaseTarget {
  name = "simulator";
  acceptsSimulatedApprovals = true;
  faults: Faults = {};
  applyCalls = 0;
  dir: string;
  existing: (path: string) => Promise<LivePage>;
  constructor(dir: string, existing: (path: string) => Promise<LivePage>) { this.dir = dir; this.existing = existing; }

  private state(): { deployments: Record<string, Deployment & { path: string; revisionHash: string }>; pages: Record<string, string> } {
    const f = join(this.dir, "state.json");
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { deployments: {}, pages: {} };
  }
  private save(s: unknown): void {
    mkdirSync(this.dir, { recursive: true });
    const f = join(this.dir, "state.json");
    writeFileSync(f + ".tmp", JSON.stringify(s, null, 2));
    renameSync(f + ".tmp", f); // atomic: a crash leaves the old state or the new one
  }
  async apply(req: { idempotencyKey: string; path: string; revisionHash: string; html: string }, signal: AbortSignal): Promise<Deployment> {
    this.applyCalls++;
    if (this.faults.failBeforeApply) throw new Error("simulated: deployment system refused the request");
    const s = this.state();
    const prior = s.deployments[req.idempotencyKey];
    if (prior) return prior;
    const before = s.pages[req.path] ?? (await this.existing(req.path).then((p) => (p.status === 200 ? p.body : null)));
    const dep = { deploymentId: newId("sim"), previous: { body: before }, path: req.path, revisionHash: req.revisionHash };
    s.deployments[req.idempotencyKey] = dep;
    s.pages[req.path] = req.html;
    this.save(s);
    if (this.faults.failAfterApply) throw new Error("simulated: connection reset after apply");
    if (this.faults.hangAfterApply) await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    return dep;
  }
  async lookup(key: string): Promise<Lookup> {
    if (this.faults.lookupUnknown) return { status: "unknown" };
    const d = this.state().deployments[key];
    return d ? { status: "applied", deploymentId: d.deploymentId, previous: d.previous } : { status: "absent" };
  }
  async fetchLive(path: string): Promise<LivePage> {
    const body = this.state().pages[path];
    if (body === undefined) return this.existing(path);
    return { status: 200, headers: {}, body: this.faults.corruptLive ? body.replace('content="index, follow"', 'content="noindex"').replace(/name="robots" content="[^"]*"/, 'name="robots" content="noindex"') : body };
  }
}
