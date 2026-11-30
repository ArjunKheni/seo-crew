import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { arr, bool, num, obj, oneOf, opt, parse, str, type Infer } from "./schema.ts";

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const configSchema = obj({
  mode: oneOf(["fixture", "live"]),
  dataDir: str({ min: 1 }),
  site: obj({
    id: str({ min: 1, max: 60, pattern: /^[a-z0-9-]+$/ }),
    name: str({ min: 1, max: 60 }),
    description: str({ min: 10, max: 400 }),
    url: str({ max: 300 }),
    priorityPaths: arr(str({ min: 1 }), { max: 50 }),
    mirrorUrls: arr(str({ min: 8 }), { max: 10 }),
    brandTerms: arr(str({ min: 2 }), { min: 1, max: 20 }),
    /** Where a call to action may point: your sign-up, pricing, store or repository page. */
    ctaUrls: arr(str({ max: 300 }), { max: 6 }),
    /** New pages are published under this path. */
    contentPrefix: str({ min: 3, max: 60, pattern: /^\/([a-z0-9-]+\/)+$/ }),
    /** Label shown on banners and posts. */
    category: str({ min: 1, max: 40 }),
  }),
  fixtures: obj({ dir: str({ min: 1 }) }),
  productEvidenceFile: str({}),
  analytics: obj({
    searchConsole: obj({ property: str({}), credentialsFile: str({}) }),
    ga4: obj({ propertyId: str({}), credentialsFile: str({}), ctaClickEvent: str({}) }),
    staleAfterDays: num({ min: 1, max: 30, int: true }),
    dropAlertPercent: num({ min: 5, max: 95 }),
  }),
  liveModel: obj({
    enabled: bool,
    model: str({}),
    spendBudgetUsd: num({ min: 0, max: 10_000 }),
    perJobMaxUsd: num({ min: 0, max: 100 }),
    maxJobsPerDay: num({ min: 0, max: 10_000, int: true }),
    maxTurns: num({ min: 1, max: 50, int: true }),
  }),
  worker: obj({
    concurrency: num({ min: 1, max: 8, int: true }),
    leaseMs: num({ min: 100, int: true }),
    heartbeatMs: num({ min: 20, int: true }),
    jobTimeoutMs: num({ min: 10, int: true }),
    maxAttempts: num({ min: 1, max: 10, int: true }),
    backoffBaseMs: num({ min: 0, int: true }),
    maxRevisions: num({ min: 1, max: 10, int: true }),
    pollMs: num({ min: 10, int: true }),
  }),
  schedule: obj({
    dailyHourUtc: num({ min: 0, max: 23, int: true }),
    availabilityFailuresBeforeAlert: num({ min: 1, max: 20, int: true }),
    crawlMaxPages: num({ min: 1, max: 500, int: true }),
    crawlDelayMs: num({ min: 0, int: true }),
  }),
  approvers: arr(obj({ id: str({ min: 1, max: 80 }), publicKeyPem: str({ min: 50 }), simulated: bool }), { max: 5 }),
  approvalTtlHours: num({ min: 1, max: 720 }),
  release: obj({
    target: oneOf(["simulator", "website", "disabled"]),
    website: opt(obj({
      sourceDir: str({ min: 1 }),
      repoDir: str({ min: 1 }),
      /** Folder of Markdown posts, relative to sourceDir. */
      contentDir: str({ min: 1 }),
      /** Folder the build writes, relative to sourceDir. */
      outputDir: str({ min: 1 }),
      /** Command and arguments run in sourceDir with SITE_URL set. "node" means this Node.js. */
      buildCommand: arr(str({ min: 1 }), { min: 1, max: 12 }),
      images: oneOf(["typographic", "photos", "off"]),
      /** Words added to every photo search, e.g. "houseplant". */
      imageSearchContext: str({ max: 60 }),
      push: bool,
      liveWaitSeconds: num({ min: 0, max: 900, int: true }),
    })),
  }),
  autopilot: opt(obj({
    enabled: bool,
    perDay: num({ min: 1, max: 5, int: true }),
    minWords: num({ min: 50, max: 5000, int: true }),
    maxBlocksPerDay: num({ min: 1, max: 20, int: true }),
    topicsFile: str({ min: 1 }),
    approverId: str({ min: 1 }),
    keyFile: str({ min: 1 }),
  })),
  dashboard: opt(obj({
    /** Key that signs Publish and Reject requests made on a dashboard. Empty = view only. */
    approverId: str({}),
    keyFile: str({}),
    port: num({ min: 0, max: 65535, int: true }),
    github: obj({
      enabled: bool,
      /** "owner/name" of a PRIVATE repository. Empty = <your login>/<site.id>-seo-dashboard. */
      repo: str({ max: 140, pattern: /^$|^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/ }),
      /** GitHub logins whose /publish comments are accepted. */
      owners: arr(str({ min: 1, max: 40, pattern: /^[A-Za-z0-9-]+$/ }), { max: 5 }),
      intervalSeconds: num({ min: 60, max: 86_400, int: true }),
    }),
  })),
  alerts: obj({ webhookUrlEnv: str({}) }),
  health: obj({ host: str({ min: 1 }), port: num({ min: 0, max: 65535, int: true }) }),
});
export type Config = Infer<typeof configSchema>;

export const resolvePath = (p: string): string => (isAbsolute(p) ? p : resolve(PROJECT_ROOT, p));

export function validateConfig(raw: unknown): Config {
  const c = parse(configSchema, raw, "config");
  const problems: string[] = [];
  for (const [name, v] of [["site.url", c.site.url], ...c.site.ctaUrls.map((u, i) => [`site.ctaUrls[${i}]`, u])] as [string, string][]) {
    if (v && !/^https:\/\/[^/\s@?#]+([/?#]\S*)?$/.test(v)) problems.push(`${name} must be an https URL without credentials`);
  }
  if (c.site.url.endsWith("/")) problems.push("site.url must not end with a slash");
  if (c.worker.heartbeatMs * 2 > c.worker.leaseMs) problems.push("worker.heartbeatMs must be at most half of worker.leaseMs");
  if (c.mode === "fixture" && c.liveModel.enabled) problems.push("liveModel.enabled requires mode \"live\"");
  if (c.mode === "live" && c.approvers.some((a) => a.simulated)) problems.push("simulated approvers are not allowed in live mode");
  if (c.release.target === "website" && !c.release.website) problems.push("release.target \"website\" needs release.website");
  if (c.release.website?.push && c.mode !== "live") problems.push("release.website.push requires mode \"live\"");
  if (c.autopilot?.enabled && !c.approvers.some((a) => a.id === c.autopilot!.approverId)) problems.push("autopilot.approverId must be one of the approvers");
  const d = c.dashboard;
  if (d && (d.approverId || d.keyFile) && !(d.approverId && d.keyFile && c.approvers.some((a) => a.id === d.approverId))) problems.push("dashboard.approverId and dashboard.keyFile go together, and the id must be one of the approvers");
  if (problems.length) throw new Error(`Invalid config: ${problems.join("; ")}`);
  return c;
}

/** Your own config once `init` has written it; the offline sample until then. */
export const defaultConfig = (): string => (existsSync(resolve(PROJECT_ROOT, "config/config.local.json")) ? "config/config.local.json" : "config/config.fixture.json");

export function loadConfig(file?: string): Config {
  const f = resolvePath(file || process.env.SEO_CREW_CONFIG || defaultConfig());
  return validateConfig(JSON.parse(readFileSync(f, "utf8")));
}
