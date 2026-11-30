// Live runtime on the Claude Agent SDK (options confirmed against the
// installed 0.3.329 type definitions). Each job is a fresh, unpersisted session
// with no built-in tools, no MCP servers, no filesystem settings and a minimal
// environment, so a session can read its prompt and answer, nothing more.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentError, type AgentRequest, type AgentResult, type AgentRuntime } from "./runtime.ts";

export type QueryFn = (p: { prompt: string; options: Record<string, unknown> }) => AsyncIterable<any>;

export async function loadSdkQuery(): Promise<QueryFn> {
  // A computed specifier: fixture-only installs have no SDK and must still type-check.
  const name: string = "@anthropic-ai/claude-agent-sdk";
  const sdk = (await import(name)) as { query: QueryFn };
  return sdk.query;
}

export class ClaudeRuntime implements AgentRuntime {
  name = "claude" as const;
  model: string;
  query: QueryFn;
  apiKey: () => string | undefined;
  constructor(model: string, query: QueryFn, apiKey: () => string | undefined = () => process.env.ANTHROPIC_API_KEY) { this.model = model; this.query = query; this.apiKey = apiKey; }

  async run(req: AgentRequest): Promise<AgentResult> {
    const key = this.apiKey();
    if (!key) throw new AgentError("ANTHROPIC_API_KEY is not set", 0);
    if (!(req.budget.maxUsd > 0)) throw new AgentError("no spend budget for this job", 0);
    const home = mkdtempSync(join(tmpdir(), "seo-crew-agent-"));
    const abort = new AbortController();
    const onAbort = () => abort.abort();
    req.signal.addEventListener("abort", onAbort);
    try {
      const stream = this.query({
        prompt: req.prompt,
        options: {
          model: this.model,
          systemPrompt: req.system,
          tools: [],
          allowedTools: [],
          mcpServers: {},
          strictMcpConfig: true,
          settingSources: [],
          permissionMode: "dontAsk",
          persistSession: false,
          maxTurns: req.budget.maxTurns,
          maxBudgetUsd: req.budget.maxUsd,
          outputFormat: { type: "json_schema", schema: req.outputSchema },
          abortController: abort,
          cwd: home,
          // Replaces the environment: release, analytics and owner credentials never reach a model process.
          env: { PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: home, TMPDIR: process.env.TMPDIR, ANTHROPIC_API_KEY: key },
        },
      });
      for await (const m of stream) {
        if (m?.type !== "result") continue;
        if (m.subtype !== "success" || m.is_error) throw new AgentError(`model session ended with ${m.subtype}`, m.total_cost_usd ?? null);
        if (m.structured_output === undefined) throw new AgentError("model returned no structured output", m.total_cost_usd ?? null);
        return { output: m.structured_output, sessionId: m.session_id, costUsd: m.total_cost_usd ?? req.budget.maxUsd, turns: m.num_turns };
      }
      throw new AgentError("model session ended without a result", null);
    } finally {
      req.signal.removeEventListener("abort", onAbort);
      rmSync(home, { recursive: true, force: true });
    }
  }
}
