// Whether a model may be used, and the spend ledger that bounds it.
import type { Config } from "../core/config.ts";
import type { AgentRuntime } from "../agents/runtime.ts";
import { DAY, newId, Rejected } from "../core/util.ts";
import type { Db } from "../db/db.ts";
import type { Job } from "../core/types.ts";

export class ModelGate {
  db: Db; config: Config; runtime: AgentRuntime | null; unavailableReason: string;
  constructor(db: Db, config: Config, runtime: AgentRuntime | null, unavailableReason = "") { this.db = db; this.config = config; this.runtime = runtime; this.unavailableReason = unavailableReason; }

  /** Spent plus still reserved. An unsettled reservation counts as spent. */
  spent(): number { return this.db.get("SELECT coalesce(sum(coalesce(actual_usd, reserved_usd)), 0) s FROM spend")!.s as number; }

  /** null when a model job may be scheduled; otherwise the reason it may not. */
  blockedReason(): string | null {
    if (!this.runtime) return this.unavailableReason || "no model runtime is configured";
    if (this.runtime.name === "fixture") return null;
    const m = this.config.liveModel;
    if (!m.enabled) return "liveModel.enabled is false";
    if (!(m.spendBudgetUsd > 0) || !(m.perJobMaxUsd > 0)) return "an explicit spend budget (spendBudgetUsd and perJobMaxUsd) is required";
    if (this.spent() + m.perJobMaxUsd > m.spendBudgetUsd + 1e-9) return `spend budget exhausted (${this.spent().toFixed(2)} of ${m.spendBudgetUsd} USD)`;
    const today = this.db.get("SELECT count(*) n FROM spend WHERE at > ?", this.db.clock.now() - DAY)!.n as number;
    if (today >= m.maxJobsPerDay) return `daily model job limit reached (${m.maxJobsPerDay})`;
    return null;
  }

  /** Reserves the job's ceiling before the call, atomically with the budget check. */
  reserve(job: Job): { id: string | null; budget: Job["budget"] } {
    return this.db.tx(() => {
      const why = this.blockedReason();
      if (why) throw new Rejected("model_unavailable", why);
      if (this.runtime!.name === "fixture") return { id: null, budget: job.budget };
      const m = this.config.liveModel;
      const budget = { maxUsd: Math.min(job.budget.maxUsd, m.perJobMaxUsd), maxTurns: Math.min(job.budget.maxTurns, m.maxTurns) };
      if (!(budget.maxUsd > 0)) throw new Rejected("model_unavailable", "this job has no spend budget");
      const id = newId("spend");
      this.db.run("INSERT INTO spend VALUES (?, ?, ?, NULL, ?)", id, job.id, budget.maxUsd, this.db.clock.now());
      return { id, budget };
    });
  }
  settle(id: string | null, actualUsd: number | null): void { if (id && actualUsd !== null) this.db.run("UPDATE spend SET actual_usd = ? WHERE id = ?", actualUsd, id); }
}
