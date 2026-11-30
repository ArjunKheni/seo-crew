// Unknown is never zero: a metric is a number only when a usable dataset reports it.
import type { Config } from "../core/config.ts";
import type { AnalyticsDataset } from "../core/types.ts";
import { DAY, iso, newId } from "../core/util.ts";
import { datesBetween, type Source } from "../adapters/analytics.ts";
import type { Db } from "../db/db.ts";

export type Freshness = "missing" | "stale" | "incomplete" | "fresh";
export interface SourceStatus { source: Source; status: Freshness; detail: string; retrievedAt: string | null; range: { start: string; end: string } | null; synthetic: boolean | null }
export type Metric = number | "unknown";
export interface Summary {
  generatedAt: string;
  sources: SourceStatus[];
  window: { start: string; end: string } | null;
  metrics: { searchImpressions: Metric; searchClicks: Metric; nonbrandedClicks: Metric; organicSessions: Metric; ctaClicks: Metric; attributableConversions: Metric };
  alerts: { metric: string; detail: string }[];
  suppressed: string[];
}

export function storeDataset(db: Db, d: AnalyticsDataset): void {
  db.run("INSERT INTO analytics_imports VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", newId("imp"), d.source, d.retrievedAt, d.range.start, d.range.end, d.complete ? 1 : 0, d.synthetic ? 1 : 0, JSON.stringify(d), db.clock.now());
  db.audit("analytics", "dataset.imported", d.source, { range: d.range, complete: d.complete, synthetic: d.synthetic, rows: d.rows.length });
}
export function latestDataset(db: Db, source: Source): AnalyticsDataset | null {
  const r = db.get("SELECT dataset FROM analytics_imports WHERE source = ? ORDER BY range_end DESC, rowid DESC LIMIT 1", source);
  return r ? (JSON.parse(r.dataset) as AnalyticsDataset) : null;
}
function status(source: Source, d: AnalyticsDataset | null, now: number, staleAfterDays: number): SourceStatus {
  if (!d) return { source, status: "missing", detail: "no dataset has been imported", retrievedAt: null, range: null, synthetic: null };
  const base = { source, retrievedAt: d.retrievedAt, range: d.range, synthetic: d.synthetic };
  const age = Math.floor((Date.parse(iso(now).slice(0, 10)) - Date.parse(d.range.end)) / DAY);
  if (age > staleAfterDays) return { ...base, status: "stale", detail: `data ends ${d.range.end}, ${age} days ago (limit ${staleAfterDays})` };
  const gaps = datesBetween(d.range.start, d.range.end).filter((day) => !d.rows.some((r) => r.date === day));
  if (!d.complete || gaps.length || !d.rows.length) return { ...base, status: "incomplete", detail: gaps.length ? `${gaps.length} days have no rows` : "the import is marked partial" };
  return { ...base, status: "fresh", detail: `complete through ${d.range.end}` };
}

export function summarize(db: Db, config: Config): Summary {
  const now = db.clock.now();
  const sc = latestDataset(db, "search_console"), ga = latestDataset(db, "ga4");
  const sources = [status("search_console", sc, now, config.analytics.staleAfterDays), status("ga4", ga, now, config.analytics.staleAfterDays)];
  const usable = (i: number) => sources[i]!.status === "fresh";
  const sum = (d: AnalyticsDataset | null, ok: boolean, key: "clicks" | "impressions" | "organicSessions" | "ctaClicks" | "conversions", filter: (r: AnalyticsDataset["rows"][number]) => boolean = () => true): Metric => {
    if (!d || !ok) return "unknown";
    const rows = d.rows.filter((r) => r[key] !== undefined && filter(r));
    return rows.length ? rows.reduce((a, r) => a + r[key]!, 0) : "unknown";
  };
  const brand = (q: string) => config.site.brandTerms.some((t) => q.toLowerCase().includes(t.toLowerCase()));
  const metrics = {
    searchImpressions: sum(sc, usable(0), "impressions"),
    searchClicks: sum(sc, usable(0), "clicks"),
    nonbrandedClicks: sum(sc, usable(0), "clicks", (r) => r.query !== undefined && !brand(r.query)),
    organicSessions: sum(ga, usable(1), "organicSessions"),
    ctaClicks: sum(ga, usable(1), "ctaClicks"),
    attributableConversions: sum(ga, usable(1), "conversions"),
  };
  const alerts: Summary["alerts"] = [], suppressed: string[] = [];
  for (const [i, d, key, label] of [[0, sc, "clicks", "search clicks"], [1, ga, "organicSessions", "organic sessions"]] as const) {
    if (!usable(i) || !d) { suppressed.push(`${label} drop alert suppressed: ${sources[i]!.source} is ${sources[i]!.status}`); continue; }
    const days = datesBetween(d.range.start, d.range.end);
    if (days.length < 14) { suppressed.push(`${label} drop alert suppressed: fewer than 14 days`); continue; }
    const total = (set: string[]) => d.rows.filter((r) => set.includes(r.date)).reduce((a, r) => a + (r[key] ?? 0), 0);
    const recent = total(days.slice(-7)), before = total(days.slice(-14, -7));
    const drop = before ? ((before - recent) / before) * 100 : 0;
    if (before >= 20 && drop >= config.analytics.dropAlertPercent) alerts.push({ metric: label, detail: `${label} fell ${Math.round(drop)}% (${before} → ${recent}), last 7 days against the 7 before; check seasonality and releases before drawing a cause` });
  }
  return { generatedAt: iso(now), sources, window: sc?.range ?? ga?.range ?? null, metrics, alerts, suppressed };
}

/** Pages whose clicks fell between the two halves of a fresh, complete 28-day import. */
export function contentDecay(db: Db, config: Config): { status: string; pages: { page: string; before: number; recent: number }[] } {
  const source = summarize(db, config).sources[0]!;
  const d = latestDataset(db, "search_console");
  const days = d ? datesBetween(d.range.start, d.range.end) : [];
  if (!d || source.status !== "fresh" || days.length < 28) return { status: `not assessed: needs 28 fresh, complete days (Search Console is ${source.status})`, pages: [] };
  const half = (set: string[], page: string) => d.rows.filter((r) => r.page === page && set.includes(r.date)).reduce((a, r) => a + (r.clicks ?? 0), 0);
  const pages = [...new Set(d.rows.flatMap((r) => (r.page ? [r.page] : [])))].map((page) => ({ page, before: half(days.slice(-28, -14), page), recent: half(days.slice(-14), page) }))
    .filter((p) => p.before >= 20 && p.recent <= p.before * (1 - config.analytics.dropAlertPercent / 100));
  return { status: "assessed from two 14-day periods; seasonality not separated", pages };
}

/** Nonbranded queries with impressions but few clicks, from a usable import only. */
export function opportunities(db: Db, config: Config): { query: string; impressions: number; clicks: number; pages: string[] }[] {
  const s = summarize(db, config);
  const d = latestDataset(db, "search_console");
  if (!d || s.sources[0]!.status !== "fresh") return [];
  const by = new Map<string, { query: string; impressions: number; clicks: number; pages: string[] }>();
  for (const r of d.rows) {
    if (!r.query || config.site.brandTerms.some((t) => r.query!.toLowerCase().includes(t.toLowerCase()))) continue;
    const o = by.get(r.query) ?? { query: r.query, impressions: 0, clicks: 0, pages: [] };
    o.impressions += r.impressions ?? 0; o.clicks += r.clicks ?? 0;
    if (r.page && !o.pages.includes(r.page)) o.pages.push(r.page);
    by.set(r.query, o);
  }
  return [...by.values()].filter((o) => o.impressions >= 50).sort((a, b) => b.impressions - b.clicks * 20 - (a.impressions - a.clicks * 20)).slice(0, 20);
}
