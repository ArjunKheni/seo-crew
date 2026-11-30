import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../core/schema.ts";
import { analyticsDatasetSchema, type AnalyticsDataset } from "../core/types.ts";
import { DAY, iso } from "../core/util.ts";
import { googlePost, serviceAccountToken } from "./google.ts";

export type Source = AnalyticsDataset["source"];
export interface AnalyticsAdapter { source: Source; fetch(now: number): Promise<AnalyticsDataset | null> }

export class FixtureAnalytics implements AnalyticsAdapter {
  source: Source;
  file: string;
  constructor(source: Source, fixturesDir: string) { this.source = source; this.file = join(fixturesDir, "analytics", `${source}.json`); }
  async fetch(): Promise<AnalyticsDataset | null> {
    return existsSync(this.file) ? parse(analyticsDatasetSchema, JSON.parse(readFileSync(this.file, "utf8")), "analytics dataset") : null;
  }
}
const day = (ms: number) => iso(ms).slice(0, 10);
export const datesBetween = (start: string, end: string) => { const out: string[] = []; for (let t = Date.parse(start); t <= Date.parse(end); t += DAY) out.push(day(t)); return out; };
const PAGE = 25_000, MAX_ROWS = 100_000;

export class SearchConsoleAdapter implements AnalyticsAdapter {
  source = "search_console" as const;
  property: string; credentials: string; fetcher: typeof fetch;
  constructor(property: string, credentials: string, fetcher: typeof fetch = fetch) { this.property = property; this.credentials = credentials; this.fetcher = fetcher; }
  async fetch(now: number): Promise<AnalyticsDataset> {
    const token = await serviceAccountToken(this.credentials, "https://www.googleapis.com/auth/webmasters.readonly", this.fetcher, now);
    const start = day(now - 31 * DAY), end = day(now - 3 * DAY); // final data lags about two to three days
    const rows: AnalyticsDataset["rows"] = [];
    let complete = true;
    for (let startRow = 0; ; startRow += PAGE) {
      const res = await googlePost(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(this.property)}/searchAnalytics/query`, token, { startDate: start, endDate: end, dimensions: ["date", "query", "page"], rowLimit: PAGE, startRow, dataState: "final" }, this.fetcher);
      const got = (res.rows ?? []) as { keys: string[]; clicks: number; impressions: number; position: number }[];
      for (const r of got) rows.push({ date: r.keys[0]!, query: r.keys[1]!, page: r.keys[2]!, clicks: r.clicks, impressions: r.impressions, position: r.position });
      if (got.length < PAGE) break;
      if (rows.length >= MAX_ROWS) { complete = false; break; }
    }
    // Totals by query omit anonymised queries, and days without data are absent.
    if (!datesBetween(start, end).every((d) => rows.some((r) => r.date === d))) complete = false;
    return parse(analyticsDatasetSchema, { source: this.source, retrievedAt: iso(now), range: { start, end }, complete, synthetic: false, rows }, "search console data");
  }
}

export class Ga4Adapter implements AnalyticsAdapter {
  source = "ga4" as const;
  propertyId: string; credentials: string; eventName: string; fetcher: typeof fetch;
  constructor(propertyId: string, credentials: string, eventName: string, fetcher: typeof fetch = fetch) { this.propertyId = propertyId; this.credentials = credentials; this.eventName = eventName; this.fetcher = fetcher; }
  async fetch(now: number): Promise<AnalyticsDataset> {
    const token = await serviceAccountToken(this.credentials, "https://www.googleapis.com/auth/analytics.readonly", this.fetcher, now);
    const start = day(now - 29 * DAY), end = day(now - DAY);
    const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(this.propertyId)}:runReport`;
    let complete = true;
    const report = async (metric: string, filter: unknown) => {
      const res = await googlePost(url, token, { dateRanges: [{ startDate: start, endDate: end }], dimensions: [{ name: "date" }, { name: "landingPage" }], metrics: [{ name: metric }], dimensionFilter: filter, limit: String(MAX_ROWS) }, this.fetcher);
      if (Number(res.rowCount ?? 0) > (res.rows?.length ?? 0) || res.metadata?.subjectToThresholding || res.metadata?.dataLossFromOtherRow) complete = false;
      return ((res.rows ?? []) as any[]).map((r) => ({ date: String(r.dimensionValues[0].value).replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3"), page: String(r.dimensionValues[1].value), value: Number(r.metricValues[0].value) }));
    };
    const exact = (fieldName: string, value: string) => ({ filter: { fieldName, stringFilter: { matchType: "EXACT", value } } });
    const sessions = await report("sessions", exact("sessionDefaultChannelGroup", "Organic Search"));
    const rows: AnalyticsDataset["rows"] = sessions.map((r) => ({ date: r.date, page: r.page, organicSessions: r.value }));
    if (this.eventName) {
      const clicks = await report("eventCount", { andGroup: { expressions: [exact("eventName", this.eventName), exact("sessionDefaultChannelGroup", "Organic Search")] } });
      for (const c of clicks) rows.push({ date: c.date, page: c.page, ctaClicks: c.value });
    }
    if (!datesBetween(start, end).every((d) => rows.some((r) => r.date === d))) complete = false;
    return parse(analyticsDatasetSchema, { source: this.source, retrievedAt: iso(now), range: { start, end }, complete, synthetic: false, rows }, "GA4 data");
  }
}
