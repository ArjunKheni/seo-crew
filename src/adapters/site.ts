import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LivePage } from "../release/targets.ts";

/** Read-only access to the allowlisted site (and configured mirrors). */
export interface SiteAdapter { fetch(url: string): Promise<LivePage> }

export class FixtureSite implements SiteAdapter {
  dir: string;
  siteUrl: string;
  /** Tests simulate outages and changes. */
  overrides = new Map<string, LivePage>();
  constructor(fixturesDir: string, siteUrl: string) { this.dir = join(fixturesDir, "site"); this.siteUrl = siteUrl; }
  async fetch(url: string): Promise<LivePage> {
    const o = this.overrides.get(url);
    if (o) return o;
    const manifest = JSON.parse(readFileSync(join(this.dir, "manifest.json"), "utf8")) as Record<string, string>;
    const key = url.startsWith(this.siteUrl + "/") ? url.slice(this.siteUrl.length) : url;
    const file = manifest[key];
    if (!file) return { status: 404, headers: {}, body: "" };
    return { status: 200, headers: {}, body: readFileSync(join(this.dir, file), "utf8").replaceAll("{{SITE}}", this.siteUrl) };
  }
}

export class LiveSite implements SiteAdapter {
  allowed: Set<string>;
  fetcher: typeof fetch;
  constructor(urls: string[], fetcher: typeof fetch = fetch) { this.allowed = new Set(urls.filter(Boolean).map((u) => new URL(u).origin)); this.fetcher = fetcher; }
  async fetch(url: string): Promise<LivePage> {
    let current = new URL(url);
    for (let hop = 0; hop < 5; hop++) {
      if (current.protocol !== "https:" || !this.allowed.has(current.origin)) throw new Error(`refusing to fetch ${current.origin}: not an allowlisted https site`);
      const res = await this.fetcher(current, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "seo-crew/0.1" } });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) { current = new URL(location, current); continue; }
      const chunks: Uint8Array[] = []; let size = 0;
      for await (const chunk of (res.body ?? []) as AsyncIterable<Uint8Array>) { size += chunk.length; if (size > 2_000_000) throw new Error("page is larger than 2 MB"); chunks.push(chunk); }
      const headers = Object.fromEntries(res.headers);
      if (current.href !== new URL(url).href) headers["x-final-url"] = current.href;
      return { status: res.status, headers, body: Buffer.concat(chunks).toString("utf8") };
    }
    throw new Error("too many redirects");
  }
}
