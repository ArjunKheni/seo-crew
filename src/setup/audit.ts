// A read-only check of a live website: robots.txt, sitemap, canonical and index
// directives, then a rate-limited crawl. No key, no model, nothing is changed.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.ts";
import { loadConfig, validateConfig, type Config } from "../core/config.ts";
import type { Finding } from "../analytics/monitor.ts";

export function auditConfig(url: string | undefined, base: Config, maxPages: number, dataDir: string): Config {
  const site = url ? { ...base.site, url: url.replace(/\/+$/, ""), priorityPaths: ["/"], mirrorUrls: [] } : base.site;
  if (!site.url || (!url && base.mode === "fixture")) throw new Error("which site? run: npm run audit -- https://your-site.com   (or run `npm run init` first)");
  return validateConfig({ ...base, mode: "live", dataDir, site, approvers: [], autopilot: undefined, dashboard: undefined, release: { target: "disabled" },
    liveModel: { ...base.liveModel, enabled: false }, alerts: { webhookUrlEnv: "" }, schedule: { ...base.schedule, crawlMaxPages: maxPages, crawlDelayMs: Math.max(base.schedule.crawlDelayMs, 500) } });
}

export async function audit(url: string | undefined, o: { config?: string; maxPages?: number; json?: boolean }, log: (s: string) => void = console.log): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), "seo-crew-audit-"));
  try {
    const config = auditConfig(url, loadConfig(o.config), o.maxPages ?? 25, dir);
    const app = await createApp(config, { runtime: null });
    try {
      if (!o.json) log(`Reading ${config.site.url} (up to ${config.schedule.crawlMaxPages} pages)…`);
      const directives = await app.monitor.directives(), crawl = await app.monitor.crawl();
      const findings: Finding[] = [...directives, ...crawl.findings];
      const home = findings.find((f) => f.id === "broken-url" && f.target === `${config.site.url}/`);
      if (home) { log(`Could not read ${home.target}: ${home.detail}. Check the address (use the final https one, with or without www).`); return 1; }
      if (o.json) log(JSON.stringify({ site: config.site.url, pages: crawl.pages, findings }, null, 2));
      else {
        for (const severity of ["critical", "warning", "info"] as const) for (const f of findings.filter((x) => x.severity === severity)) log(`${severity.toUpperCase().padEnd(9)}${f.id.padEnd(26)}${f.target}\n         ${f.detail}`);
        log(`\n${crawl.pages} pages read, ${findings.length} findings. Static HTML only: no JavaScript rendering, speed or indexing checks.`);
      }
      return findings.some((f) => f.severity === "critical") ? 2 : 0;
    } finally { app.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
