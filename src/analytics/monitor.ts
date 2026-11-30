// Deterministic site monitoring. Findings are recorded; nothing is changed.
import { readPage, sitemapLocs, validLastmod } from "../checks/html.ts";
import type { Config } from "../core/config.ts";
import { errorText, hashOf, sha256 } from "../core/util.ts";
import type { SiteAdapter } from "../adapters/site.ts";
import type { Workflow } from "../workflow/workflow.ts";
import type { SitePage } from "../checks/content.ts";
import type { LivePage } from "../release/targets.ts";

export interface Finding { id: string; severity: "info" | "warning" | "critical"; target: string; detail: string }
const safeFetch = async (site: SiteAdapter, url: string): Promise<LivePage & { error?: string }> => site.fetch(url).catch((e) => ({ status: 0, headers: {}, body: "", error: e?.cause?.code ? `${errorText(e)} (${e.cause.code})` : errorText(e) }));
const urlsOf = (config: Config) => [...new Set(["/", ...config.site.priorityPaths])].map((p) => config.site.url + p);

export class Monitor {
  wf: Workflow; site: SiteAdapter; config: Config;
  constructor(wf: Workflow, site: SiteAdapter, config: Config) { this.wf = wf; this.site = site; this.config = config; }
  private get db() { return this.wf.jobs.db; }
  private record(kind: string, target: string, ok: boolean, data: unknown): void { this.db.run("INSERT INTO observations (kind, target, ok, data, at) VALUES (?, ?, ?, ?, ?)", kind, target, ok ? 1 : 0, JSON.stringify(data), this.db.clock.now()); }
  private last(kind: string, target: string): any { const r = this.db.get("SELECT data FROM observations WHERE kind = ? AND target = ? ORDER BY seq DESC LIMIT 1", kind, target); return r ? JSON.parse(r.data) : null; }

  async availability(): Promise<Finding[]> {
    const out: Finding[] = [];
    const need = this.config.schedule.availabilityFailuresBeforeAlert;
    for (const url of urlsOf(this.config)) {
      const res = await safeFetch(this.site, url);
      const ok = res.status === 200;
      this.record("availability", url, ok, { status: res.status, error: res.error });
      const recent = this.db.all("SELECT ok FROM observations WHERE kind = 'availability' AND target = ? ORDER BY seq DESC LIMIT ?", url, need);
      if (!ok) out.push({ id: "unavailable", severity: "warning", target: url, detail: res.error ?? `HTTP ${res.status}` });
      if (recent.length === need && recent.every((r) => !r.ok)) this.wf.incident(`availability:${url}`, "availability", "critical", `${url} failed ${need} checks in a row (${res.error ?? `HTTP ${res.status}`})`);
      if (ok) this.wf.resolveIncident(`availability:${url}`);
    }
    return out;
  }

  /** robots.txt, sitemap, canonical and index directives, compared with the last observation. */
  async directives(): Promise<Finding[]> {
    const out: Finding[] = [];
    const base = this.config.site.url;
    const compare = (kind: string, target: string, now: Record<string, unknown>, ok: boolean) => {
      const before = this.last(kind, target);
      this.record(kind, target, ok, now);
      if (before && hashOf(before) !== hashOf(now)) {
        const detail = `${kind} changed for ${target}: ${JSON.stringify(before)} → ${JSON.stringify(now)}`.slice(0, 1500);
        out.push({ id: `${kind}-changed`, severity: "warning", target, detail });
        this.wf.incident(`${kind}:${target}:${hashOf(now)}`, `${kind}_changed`, "warning", detail);
      }
    };
    const critical = (id: string, target: string, detail: string) => { out.push({ id, severity: "critical", target, detail }); this.wf.incident(`${id}:${target}`, id, "critical", detail); };

    const robots = await safeFetch(this.site, `${base}/robots.txt`);
    compare("robots", `${base}/robots.txt`, { status: robots.status, sha: sha256(robots.body) }, robots.status === 200);
    if (robots.status !== 200) out.push({ id: "robots-unavailable", severity: "warning", target: `${base}/robots.txt`, detail: `HTTP ${robots.status}` });
    else if (/user-agent:\s*\*[^]*?^disallow:\s*\/\s*$/im.test(robots.body)) critical("robots-blocks-site", `${base}/robots.txt`, "robots.txt disallows the whole site");

    const map = await safeFetch(this.site, `${base}/sitemap.xml`);
    const entries = sitemapLocs(map.body);
    compare("sitemap", `${base}/sitemap.xml`, { status: map.status, urls: entries.map((e) => e.loc).sort() }, map.status === 200 && entries.length > 0);
    if (map.status !== 200 || !entries.length) out.push({ id: "sitemap-unavailable", severity: "warning", target: `${base}/sitemap.xml`, detail: `HTTP ${map.status}, ${entries.length} URLs` });
    const badDates = entries.filter((e) => e.lastmod !== null && !validLastmod(e.lastmod));
    if (badDates.length) out.push({ id: "sitemap-lastmod-invalid", severity: "warning", target: `${base}/sitemap.xml`, detail: `${badDates.length} lastmod values are not W3C dates, for example "${badDates[0]!.lastmod}" on ${badDates[0]!.loc}` });
    const foreign = entries.filter((e) => !e.loc.startsWith(base + "/"));
    if (foreign.length) out.push({ id: "sitemap-foreign-url", severity: "warning", target: `${base}/sitemap.xml`, detail: `${foreign.length} URLs are outside ${base}` });

    for (const url of urlsOf(this.config)) {
      const res = await safeFetch(this.site, url);
      if (res.status !== 200) continue; // availability reports this; a failed fetch is not a directive change
      const p = readPage(res.body);
      const now = { canonical: p.canonicals, robots: p.robots, xRobotsTag: res.headers["x-robots-tag"] ?? "" };
      compare("directives", url, now, true);
      if (/noindex|\bnone\b/i.test(`${now.robots} ${now.xRobotsTag}`)) critical("noindex", url, `${url} is set to noindex`);
      if (p.canonicals.length > 1 || (p.canonicals[0] && p.canonicals[0] !== url)) out.push({ id: "canonical-mismatch", severity: "warning", target: url, detail: `canonical ${p.canonicals.join(", ")}` });
    }
    // A second host that serves the same pages and calls itself canonical competes with the real one.
    for (const mirror of this.config.site.mirrorUrls) {
      const res = await safeFetch(this.site, mirror);
      if (res.status !== 200) continue;
      const canonical = readPage(res.body).canonicals[0] ?? "";
      if (!canonical.startsWith(base)) {
        const final = res.headers["x-final-url"];
        const detail = `${mirror} ${final ? `redirects to ${final}, which answers` : "answers"} 200 with canonical "${canonical || "none"}" instead of pointing to ${base}`;
        out.push({ id: "duplicate-host", severity: "warning", target: mirror, detail });
        this.wf.incident(`duplicate-host:${mirror}`, "duplicate_host", "warning", detail);
      }
    }
    return out;
  }

  /** Reads the sitemap's pages, for crawl findings and as the inventory research and QA compare against. */
  async inventory(maxPages = this.config.schedule.crawlMaxPages): Promise<SitePage[]> {
    const base = this.config.site.url;
    const map = await safeFetch(this.site, `${base}/sitemap.xml`);
    const out: SitePage[] = [];
    for (const { loc } of sitemapLocs(map.body).slice(0, maxPages)) {
      if (!loc.startsWith(base + "/")) continue;
      if (out.length && this.config.schedule.crawlDelayMs) await new Promise((r) => setTimeout(r, this.config.schedule.crawlDelayMs));
      const res = await safeFetch(this.site, loc);
      if (res.status !== 200) continue;
      const p = readPage(res.body);
      out.push({ path: loc.slice(base.length), title: p.title, text: p.text });
    }
    return out;
  }

  async crawl(sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<{ pages: number; findings: Finding[] }> {
    const base = this.config.site.url, max = this.config.schedule.crawlMaxPages;
    const map = await safeFetch(this.site, `${base}/sitemap.xml`);
    const listed = new Set(sitemapLocs(map.body).map((e) => e.loc).filter((u) => u.startsWith(base + "/")));
    const queue = [base + "/", ...listed], seen = new Set<string>(), linked = new Set<string>(), titles = new Map<string, string>();
    const findings: Finding[] = [];
    while (queue.length && seen.size < max) {
      const url = queue.shift()!;
      if (seen.has(url)) continue;
      seen.add(url);
      const res = await safeFetch(this.site, url);
      if (res.status !== 200) findings.push({ id: "broken-url", severity: "warning", target: url, detail: res.error ?? `HTTP ${res.status}` });
      else {
        const p = readPage(res.body);
        if (!p.title) findings.push({ id: "missing-title", severity: "warning", target: url, detail: "no title" });
        else if (titles.has(p.title)) findings.push({ id: "duplicate-title", severity: "info", target: url, detail: `same title as ${titles.get(p.title)}` });
        else titles.set(p.title, url);
        if (p.h1s.length !== 1) findings.push({ id: "h1-count", severity: "info", target: url, detail: `${p.h1s.length} h1 elements` });
        if (/page not found|404/i.test(p.h1s[0] ?? "")) findings.push({ id: "soft-404", severity: "warning", target: url, detail: "returns 200 but reads as a missing page" });
        for (const l of p.links) {
          let next: URL;
          try { next = new URL(l.href, url); } catch { continue; }
          next.hash = "";
          if (next.origin !== new URL(base).origin || next.search) continue;
          if (next.href !== url) linked.add(next.href);
          if (!seen.has(next.href)) queue.push(next.href);
        }
      }
      if (this.config.schedule.crawlDelayMs) await sleep(this.config.schedule.crawlDelayMs);
    }
    if (!queue.length) for (const u of listed) if (u !== base + "/" && !linked.has(u)) findings.push({ id: "orphan", severity: "info", target: u, detail: "in the sitemap but no crawled page links to it" });
    this.record("crawl", base, findings.every((f) => f.severity !== "critical"), { pages: seen.size, truncated: queue.length > 0, findings });
    return { pages: seen.size, findings };
  }
}
