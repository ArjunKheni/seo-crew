import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { redact, errorText } from "../core/util.ts";

/** Local file by default. A webhook is used only if the operator names an environment variable that holds it. */
export class Alerts {
  file: string; webhookEnv: string; fetcher: typeof fetch;
  constructor(dataDir: string, webhookEnv: string, fetcher: typeof fetch = fetch) { mkdirSync(dataDir, { recursive: true }); this.file = join(dataDir, "alerts.jsonl"); this.webhookEnv = webhookEnv; this.fetcher = fetcher; }
  get webhook(): string | undefined { return this.webhookEnv ? process.env[this.webhookEnv] : undefined; }
  send(alert: Record<string, unknown>, at: number): void {
    const line = JSON.stringify(redact({ at: new Date(at).toISOString(), ...alert }));
    appendFileSync(this.file, line + "\n");
    const url = this.webhook;
    if (url) void this.fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, body: line, signal: AbortSignal.timeout(10_000) }).catch((e) => appendFileSync(this.file, JSON.stringify({ webhookError: errorText(e) }) + "\n"));
  }
}
