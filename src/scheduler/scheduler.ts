import type { App } from "../app.ts";
import { DAY, HOUR, iso, MINUTE } from "../core/util.ts";
import { spec } from "../pipeline/specs.ts";

const TRIGGERS = [
  { type: "availability_check", every: 15 * MINUTE, offset: () => 0, objective: "Check homepage and priority URL availability" },
  { type: "directives_check", every: HOUR, offset: () => 0, objective: "Check robots.txt, sitemap, canonical and index directives" },
  { type: "analytics_daily", every: DAY, offset: (hour: number) => hour * HOUR, objective: "Import analytics, triage changes and write the digest" },
  // Weeks start Monday: 1970-01-01 was a Thursday.
  { type: "weekly_crawl", every: 7 * DAY, offset: (hour: number) => 4 * DAY + hour * HOUR, objective: "Rate-limited crawl, content decay review and reprioritisation" },
] as const;

export const windowStart = (now: number, every: number, offset: number) => Math.floor((now - offset) / every) * every + offset;

export class Scheduler {
  app: App;
  constructor(app: App) { this.app = app; }
  /**
   * Enqueues the current window of every trigger. The dedup key makes repeated
   * or concurrent ticks harmless. Missed windows are not backfilled.
   */
  tick(): string[] {
    const { db, jobs, config } = this.app;
    if (db.paused) return [];
    const created: string[] = [];
    for (const t of TRIGGERS) {
      if (!config.site.url) continue;
      if (t.type === "analytics_daily" && !this.app.analytics.length) continue;
      const start = windowStart(db.clock.now(), t.every, t.offset(config.schedule.dailyHourUtc));
      const { job, created: isNew } = jobs.enqueue(spec(config, t.type, { objective: t.objective, inputs: { window: iso(start) }, targetUrls: config.site.priorityPaths, dedupKey: `${config.site.id}:${t.type}:${iso(start)}` }), "scheduler");
      if (isNew) created.push(job.id);
    }
    db.setSetting("last_tick", iso(db.clock.now()));
    return created;
  }
}
