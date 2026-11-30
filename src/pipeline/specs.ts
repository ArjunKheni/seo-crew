// Every job the system creates is described here, so scope, actions and
// acceptance checks are decided by code, not by a model.
import type { Config } from "../core/config.ts";
import type { JobSpec, JobType, Role } from "../core/types.ts";
import { ROLE_POLICIES } from "../agents/roles.ts";

const CAPS: Record<JobType, string[]> = {
  director_plan: ["010", "191", "192", "193"],
  research_brief: ["004", "021", "022", "026", "034", "036", "071", "076", "077"],
  draft_page: ["078", "081", "082", "083", "084", "086", "087", "088", "090"],
  technical_review: ["044", "051", "063", "069", "090", "103", "104"],
  qa_review: ["091", "092", "095", "097", "181", "182", "183", "184", "185", "188", "189"],
  distribution_plan: ["141", "142", "146", "147", "149"],
  analytics_report: ["151", "152", "153", "160"],
  availability_check: ["171", "178"],
  directives_check: ["043", "045", "051", "172", "173"],
  analytics_daily: ["151", "153", "154", "155", "159", "174"],
  weekly_crawl: ["025", "035", "036", "042", "099"],
  release: ["190", "195", "199"],
  design_assets: [],
};
const ACCEPT: Record<JobType, string[]> = {
  director_plan: ["each assignment names its capabilities and acceptance checks", "no assignment publishes or contacts anyone"],
  research_brief: ["every claim id exists in the product evidence", "overlap with existing URLs is stated", "unvalidated intent is labelled unvalidated"],
  draft_page: ["follows the brief", "every product statement cites a verified claim", "no testimonials without consent"],
  technical_review: ["deterministic checks recorded for the exact revision"],
  qa_review: ["independent verification of claims against original sources", "verdict bound to the exact revision hash"],
  distribution_plan: ["drafts only; nothing is sent"],
  analytics_report: ["every recommendation cites a measurement; missing data is called unknown"],
  availability_check: ["homepage and priority URLs checked"],
  directives_check: ["robots, sitemap, canonical and index directives compared"],
  analytics_daily: ["freshness recorded per source", "alerts suppressed on missing or partial data"],
  weekly_crawl: ["rate-limited crawl of the allowlisted site"],
  release: ["live page serves the approved revision"],
  design_assets: ["headline is the draft's own", "photos are licensed and not already used where possible"],
};

export function spec(config: Config, type: Exclude<JobType, "release">, o: { objective: string; dedupKey: string; targetUrls?: string[]; inputs?: Record<string, unknown>; capabilityIds?: string[]; acceptanceChecks?: string[]; evidenceSnapshotIds?: string[] }): JobSpec {
  const role = (Object.keys(ROLE_POLICIES) as Role[]).find((r) => ROLE_POLICIES[r].jobTypes.includes(type))!;
  const w = config.worker;
  return {
    type, role, objective: o.objective, dedupKey: o.dedupKey, targetUrls: o.targetUrls ?? [], siteScope: config.site.id,
    inputs: o.inputs ?? {}, evidenceSnapshotIds: o.evidenceSnapshotIds ?? [], capabilityIds: [...new Set([...CAPS[type], ...(o.capabilityIds ?? [])])],
    acceptanceChecks: [...ACCEPT[type], ...(o.acceptanceChecks ?? [])].slice(0, 30),
    allowedActions: ROLE_POLICIES[role].actions as JobSpec["allowedActions"],
    maxAttempts: w.maxAttempts, timeoutMs: w.jobTimeoutMs,
    budget: { maxUsd: config.liveModel.perJobMaxUsd, maxTurns: config.liveModel.maxTurns },
  };
}
