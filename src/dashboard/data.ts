// The one payload both dashboards show.
import type { App } from "../app.ts";
import { loadCatalog, STATUSES } from "../agents/catalog.ts";
import { snapshot } from "../status/snapshot.ts";

export function dashboardData(app: App) {
  const c = app.config;
  const skills = loadCatalog();
  return {
    site: { name: c.site.name, url: c.site.url },
    publishing: !!(c.dashboard?.approverId && c.dashboard.keyFile),
    modelJobs: app.models.blockedReason() ?? "schedulable",
    skills: STATUSES.map((status) => ({ status, count: skills.filter((s) => s.status === status).length })),
    ...snapshot(app.db, c.mode, app.db.clock.now(), c.site.contentPrefix, !!c.release.website && c.release.website.images !== "off"),
  };
}
export type DashboardData = ReturnType<typeof dashboardData>;
