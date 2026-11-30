// Role-scoped data access. A role reads only through its granted tools, and
// every tool is read-only. Agents receive the results, never a database handle.
import type { Job, Role } from "../core/types.ts";
import { Rejected } from "../core/util.ts";
import { ROLE_POLICIES, type Tool } from "./roles.ts";
import type { Db } from "../db/db.ts";

export type ToolImpl = (job: Job) => unknown | Promise<unknown>;

export class ToolBroker {
  db: Db;
  tools: Record<Tool, ToolImpl>;
  constructor(db: Db, tools: Record<Tool, ToolImpl>) { this.db = db; this.tools = tools; }
  async read(role: Role, tool: Tool, job: Job): Promise<unknown> {
    if (!ROLE_POLICIES[role].tools.includes(tool)) {
      this.db.audit(role, "tool.refused", job.id, { tool });
      throw new Rejected("forbidden", `role ${role} has no tool ${tool}`);
    }
    return this.tools[tool](job);
  }
  async context(job: Job): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const tool of ROLE_POLICIES[job.role].tools) out[tool] = await this.read(job.role, tool, job);
    return out;
  }
}
