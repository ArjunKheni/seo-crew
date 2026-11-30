// Scripted stand-in for the model. It proves the workflow, permissions and
// gates; it says nothing about the quality of live model output.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { newId } from "../core/util.ts";
import type { AgentRequest, AgentResult, AgentRuntime } from "./runtime.ts";

export class FixtureRuntime implements AgentRuntime {
  name = "fixture" as const;
  dir: string;
  vars: Record<string, string>;
  /** Tests replace one role's behaviour. */
  overrides: Partial<Record<AgentRequest["jobType"], (req: AgentRequest) => unknown>> = {};
  calls: AgentRequest[] = [];
  constructor(fixturesDir: string, vars: Record<string, string>) { this.dir = fixturesDir; this.vars = vars; }

  private load(name: string): unknown {
    const raw = readFileSync(join(this.dir, "drafts", name), "utf8");
    return JSON.parse(raw.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (!(k in this.vars)) throw new Error(`fixture variable ${k} is not set`); return JSON.stringify(this.vars[k]).slice(1, -1); }));
  }
  async run(req: AgentRequest): Promise<AgentResult> {
    this.calls.push(req);
    const o = this.overrides[req.jobType];
    const output = o ? await o(req) : this.respond(req);
    return { output, sessionId: newId(`fixture-${req.role}`), costUsd: 0, turns: 1 };
  }
  private respond(req: AgentRequest): unknown {
    switch (req.jobType) {
      case "director_plan": return this.load("director-plan.json");
      case "research_brief": return this.load("research-brief.json");
      // The first draft carries a seeded unsupported claim; feedback yields the corrected one.
      case "draft_page": return this.load((req.context.qa_feedback as unknown[] | undefined)?.length ? "page-v2.json" : "page-v1.json");
      case "technical_review": return { summary: "Fixture technical agent: no model judgment; the deterministic findings stand.", findings: [] };
      case "qa_review": return { verdict: "PASS", summary: "Fixture reviewer: no semantic review was performed. The verdict rests on the deterministic checks.", checks: [{ id: "semantic-review", verdict: "PASS", detail: "not performed in fixture mode", evidence: [] }] };
      case "distribution_plan": return this.load("distribution-plan.json");
      case "analytics_report": return { summary: "Fixture analytics agent: see the deterministic digest.", recommendations: [] };
      default: throw new Error(`no fixture behaviour for ${req.jobType}`);
    }
  }
}
