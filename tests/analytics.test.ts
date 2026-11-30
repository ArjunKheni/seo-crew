// Required failure: missing or stale analytics is reported accurately. Plus monitoring and adapters.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Ga4Adapter, SearchConsoleAdapter } from "../src/adapters/analytics.ts";
import { LiveSite } from "../src/adapters/site.ts";
import { contentDecay, latestDataset, storeDataset, summarize } from "../src/analytics/summary.ts";
import type { AnalyticsDataset } from "../src/core/types.ts";
import { DAY, ManualClock } from "../src/core/util.ts";
import { Scheduler } from "../src/scheduler/scheduler.ts";
import { count, makeApp, NOW, tempDir } from "./helpers.ts";

const fixture = (s: string): AnalyticsDataset => JSON.parse(readFileSync(`fixtures/analytics/${s}.json`, "utf8"));
const drop = (d: AnalyticsDataset) => { const last = [...new Set(d.rows.map((r) => r.date))].sort().slice(-7); for (const r of d.rows) if (last.includes(r.date)) { if (r.clicks !== undefined) r.clicks = 0; if (r.organicSessions !== undefined) r.organicSessions = 0; } return d; };

test("missing analytics is unknown, not zero", async () => {
  const { app } = await makeApp();
  const s = summarize(app.db, app.config);
  assert.deepEqual(s.sources.map((x) => x.status), ["missing", "missing"]);
  assert.ok(Object.values(s.metrics).every((v) => v === "unknown"));
  assert.equal(s.alerts.length, 0);
  assert.equal(s.suppressed.length, 2);
});

test("fresh data reports each metric separately and conversions stay unknown", async () => {
  const { app } = await makeApp();
  storeDataset(app.db, fixture("search_console")); storeDataset(app.db, fixture("ga4"));
  const s = summarize(app.db, app.config);
  assert.deepEqual(s.sources.map((x) => x.status), ["fresh", "fresh"]);
  assert.equal(typeof s.metrics.searchImpressions, "number");
  assert.ok((s.metrics.nonbrandedClicks as number) < (s.metrics.searchClicks as number));
  assert.equal(typeof s.metrics.ctaClicks, "number");
  assert.equal(s.metrics.attributableConversions, "unknown");
  assert.equal(s.sources[0]!.synthetic, true);
});

test("stale data is reported and suppresses alerts", async () => {
  const clock = new ManualClock(NOW);
  const { app } = await makeApp({ clock });
  storeDataset(app.db, drop(fixture("search_console"))); storeDataset(app.db, drop(fixture("ga4")));
  assert.equal(summarize(app.db, app.config).alerts.length, 2, "a real drop alerts while fresh");
  clock.advance(10 * DAY);
  const s = summarize(app.db, app.config);
  assert.deepEqual(s.sources.map((x) => x.status), ["stale", "stale"]);
  assert.match(s.sources[0]!.detail, /data ends 2026-11-27, 13 days ago/);
  assert.equal(s.metrics.searchClicks, "unknown");
  assert.equal(s.alerts.length, 0);
});

test("incomplete imports suppress traffic alerts", async () => {
  const { app } = await makeApp();
  const partial = drop(fixture("search_console")); partial.complete = false;
  const gappy = drop(fixture("ga4")); gappy.rows = gappy.rows.filter((r) => r.date !== "2026-11-25");
  storeDataset(app.db, partial); storeDataset(app.db, gappy);
  const s = summarize(app.db, app.config);
  assert.deepEqual(s.sources.map((x) => x.status), ["incomplete", "incomplete"]);
  assert.equal(s.alerts.length, 0);
});

test("a failing import is recorded in the digest and schedules no triage", async () => {
  const { app, worker } = await makeApp();
  app.analytics = [{ source: "search_console", fetch: async () => { throw new Error("quota exceeded"); } }, { source: "ga4", fetch: async () => null }];
  new Scheduler(app).tick();
  await worker.drain();
  const job = app.jobs.list({ type: "analytics_daily" })[0]!;
  const digest = app.wf.artifact<any>(job.id, "digest")!.content;
  assert.deepEqual(digest.importErrors, ["search_console: quota exceeded", "ga4: no data available"]);
  assert.equal(digest.metrics.searchClicks, "unknown");
  assert.equal(app.jobs.list({ type: "director_plan" }).length, 0);
  assert.equal(latestDataset(app.db, "ga4"), null);
});

test("content decay is assessed only from fresh data", async () => {
  const { app } = await makeApp();
  assert.match(contentDecay(app.db, app.config).status, /not assessed/);
  const d = fixture("search_console");
  const recent = [...new Set(d.rows.map((r) => r.date))].sort().slice(-14);
  for (const r of d.rows) r.clicks = recent.includes(r.date) ? 0 : 5;
  storeDataset(app.db, d);
  assert.ok(contentDecay(app.db, app.config).pages.length > 0);
});

test("availability alerts only after repeated failures, and resolves", async () => {
  const { app, site } = await makeApp();
  const url = "https://sproutlog.example/";
  site.overrides.set(url, { status: 503, headers: {}, body: "" });
  await app.monitor.availability(); await app.monitor.availability();
  assert.equal(count(app, "incidents"), 0);
  await app.monitor.availability();
  assert.equal(count(app, "incidents", "kind = 'availability' AND resolved_at IS NULL"), 1);
  assert.ok(readFileSync(join(app.dataDir, "alerts.jsonl"), "utf8").includes("failed 3 checks"));
  site.overrides.delete(url);
  await app.monitor.availability();
  assert.equal(count(app, "incidents", "resolved_at IS NULL"), 0);
});

test("directive, sitemap, robots and duplicate-host changes are detected", async () => {
  const { app, site } = await makeApp();
  const base = "https://sproutlog.example";
  const first = await app.monitor.directives();
  assert.deepEqual(first.map((f) => f.id), ["sitemap-lastmod-invalid"]);
  site.overrides.set(`${base}/`, { status: 200, headers: { "x-robots-tag": "noindex" }, body: `<title>t</title><link rel="canonical" href="https://mirror.example/"><h1>h</h1>` });
  site.overrides.set(`${base}/robots.txt`, { status: 200, headers: {}, body: "User-agent: *\nDisallow: /\n" });
  site.overrides.set(`${base}/sitemap.xml`, { status: 200, headers: {}, body: `<urlset><url><loc>${base}/</loc></url></urlset>` });
  app.config.site.mirrorUrls = ["https://mirror.example/"];
  site.overrides.set("https://mirror.example/", { status: 200, headers: {}, body: `<link rel="canonical" href="https://mirror.example/">` });
  const ids = (await app.monitor.directives()).map((f) => f.id);
  for (const id of ["robots-changed", "robots-blocks-site", "sitemap-changed", "directives-changed", "noindex", "canonical-mismatch", "duplicate-host"]) assert.ok(ids.includes(id), id);
});

test("the crawl stays on the allowlisted site and finds broken and orphaned pages", async () => {
  const { app, site } = await makeApp();
  const base = "https://sproutlog.example";
  site.overrides.set(`${base}/blog/`, { status: 200, headers: {}, body: `<title>J</title><h1>J</h1><a href="/gone/">gone</a><a href="https://other.example/">x</a>` });
  const r = await app.monitor.crawl();
  assert.ok(r.findings.some((f) => f.id === "broken-url" && f.target === `${base}/gone/`));
  assert.ok(r.findings.some((f) => f.id === "orphan" && f.target.endsWith("/blog/how-often-to-water-houseplants/")));
  assert.ok(!r.findings.some((f) => f.target.includes("other.example")));
});

test("the live site adapter refuses other hosts, plain http and off-site redirects", async () => {
  const asked: string[] = [];
  const site = new LiveSite(["https://site.example"], (async (u: URL) => { asked.push(String(u)); return new Response("", { status: 302, headers: { location: "https://evil.example/steal" } }); }) as typeof fetch);
  await assert.rejects(site.fetch("https://evil.example/"), /allowlisted/);
  await assert.rejects(site.fetch("http://site.example/"), /allowlisted/);
  await assert.rejects(site.fetch("https://site.example/a"), /allowlisted/);
  assert.deepEqual(asked, ["https://site.example/a"]);
});

function credentials() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const file = join(tempDir(), "sa.json");
  writeFileSync(file, JSON.stringify({ type: "service_account", client_email: "reader@project.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }), token_uri: "https://evil.example/token" }));
  return file;
}
function google(responses: (url: string, body: any) => unknown) {
  const calls: { url: string; body: any; headers: any }[] = [];
  const fetcher = (async (url: string, init: any) => {
    const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : JSON.parse(init.body);
    calls.push({ url: String(url), body, headers: init.headers });
    return Response.json(String(url).includes("oauth2") ? { access_token: "ya29.fake-token-for-test" } : responses(String(url), body));
  }) as typeof fetch;
  return { calls, fetcher };
}
const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString());

test("Search Console adapter: read-only scope, fixed token host, partial data marked incomplete (mocked)", async () => {
  const g = google(() => ({ rows: [{ keys: ["2026-11-20", "plant care app", "https://site.example/"], clicks: 1, impressions: 10, position: 12 }] }));
  const d = await new SearchConsoleAdapter("sc-domain:site.example", credentials(), g.fetcher).fetch(Date.parse(NOW));
  assert.equal(g.calls[0]!.url, "https://oauth2.googleapis.com/token");
  assert.equal(claims(g.calls[0]!.body.assertion).scope, "https://www.googleapis.com/auth/webmasters.readonly");
  assert.equal(g.calls[1]!.url, "https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Asite.example/searchAnalytics/query");
  assert.deepEqual(g.calls[1]!.body.dimensions, ["date", "query", "page"]);
  assert.equal(d.complete, false);
  assert.equal(d.synthetic, false);
});

test("GA4 adapter: organic filter, read-only scope, no event means no call-to-action clicks (mocked)", async () => {
  const g = google(() => ({ rowCount: 1, rows: [{ dimensionValues: [{ value: "20261120" }, { value: "/" }], metricValues: [{ value: "4" }] }] }));
  const d = await new Ga4Adapter("123456", credentials(), "", g.fetcher).fetch(Date.parse(NOW));
  assert.equal(claims(g.calls[0]!.body.assertion).scope, "https://www.googleapis.com/auth/analytics.readonly");
  assert.equal(g.calls.length, 2);
  assert.equal(g.calls[1]!.url, "https://analyticsdata.googleapis.com/v1beta/properties/123456:runReport");
  assert.equal(g.calls[1]!.body.dimensionFilter.filter.stringFilter.value, "Organic Search");
  assert.deepEqual(d.rows, [{ date: "2026-11-20", page: "/", organicSessions: 4 }]);
});

test("a failed Google request reports the host and status only", async () => {
  const fetcher = (async () => new Response("secret body", { status: 403 })) as typeof fetch;
  await assert.rejects(new Ga4Adapter("1", credentials(), "", fetcher).fetch(Date.parse(NOW)), (e: Error) => /HTTP 403/.test(e.message) && !e.message.includes("secret"));
});
