import type { JobType, Role } from "../core/types.ts";

export interface AgentRequest {
  role: Role;
  jobId: string;
  jobType: JobType;
  system: string;
  /** Everything the agent may see, already filtered by its role's tool grants. */
  context: Record<string, unknown>;
  prompt: string;
  outputSchema: Record<string, unknown>;
  signal: AbortSignal;
  budget: { maxUsd: number; maxTurns: number };
}
export interface AgentResult { output: unknown; sessionId: string; costUsd: number; turns: number }
export interface AgentRuntime {
  name: "fixture" | "claude";
  run(req: AgentRequest): Promise<AgentResult>;
}
/** A model call that ended in error; carries what it cost so spend stays accurate. */
export class AgentError extends Error {
  costUsd: number | null;
  constructor(message: string, costUsd: number | null) { super(message); this.costUsd = costUsd; }
}
