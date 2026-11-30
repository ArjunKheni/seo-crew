import { anyObject, arr, bool, num, obj, oneOf, opt, str, type Infer } from "./schema.ts";

export const ROLES = ["director", "research", "technical", "content", "distribution", "analytics", "qa", "release_runner", "designer"] as const;
export type Role = (typeof ROLES)[number];

export const STATES = ["queued", "running", "proposed", "qa_pending", "qa_passed", "awaiting_approval", "approved", "releasing", "released", "verified", "completed", "revise", "blocked", "failed", "needs_attention"] as const;
export type State = (typeof STATES)[number];

export const JOB_TYPES = [
  "director_plan", "research_brief", "draft_page", "technical_review", "qa_review", "distribution_plan", "analytics_report",
  "availability_check", "directives_check", "analytics_daily", "weekly_crawl", "release", "design_assets",
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const ACTIONS = ["read_data", "write_research", "write_draft", "write_findings", "record_qa", "propose_jobs", "check_site", "import_analytics", "apply_release", "write_design"] as const;

const id = str({ min: 1, max: 120, pattern: /^[A-Za-z0-9_.:-]+$/ });
const path = str({ min: 1, max: 200, pattern: /^\/(?!\/)[A-Za-z0-9\/_.-]*$/ });
export const capabilityId = str({ min: 3, max: 3, pattern: /^[0-9]{3}$/ });

/** What a caller provides to create a job. */
export const jobSpecSchema = obj({
  type: oneOf(JOB_TYPES),
  role: oneOf(ROLES),
  capabilityIds: arr(capabilityId, { max: 40 }),
  objective: str({ min: 5, max: 2000 }),
  targetUrls: arr(str({ min: 1, max: 500 }), { max: 50 }),
  siteScope: id,
  inputs: anyObject,
  evidenceSnapshotIds: arr(id, { max: 100 }),
  acceptanceChecks: arr(str({ min: 3, max: 500 }), { min: 1, max: 30 }),
  allowedActions: arr(oneOf(ACTIONS)),
  maxAttempts: num({ min: 1, max: 10, int: true }),
  timeoutMs: num({ min: 10, max: 3_600_000, int: true }),
  budget: obj({ maxUsd: num({ min: 0, max: 100 }), maxTurns: num({ min: 1, max: 50, int: true }) }),
  dedupKey: str({ min: 3, max: 300 }),
});
export type JobSpec = Infer<typeof jobSpecSchema>;

export interface Job extends JobSpec {
  id: string; state: State; attemptCount: number; revisionCount: number; runAfter: number;
  leaseOwner: string | null; leaseToken: string | null; leaseExpiresAt: number | null;
  currentRevision: string | null; parentJobId: string | null; lastError: string | null;
  createdAt: number; updatedAt: number;
}

export const evidenceSchema = obj({
  sourceId: id,
  url: opt(str({ max: 500 })),
  retrievedAt: str({ min: 10, max: 40 }),
  excerpt: str({ min: 1, max: 4000 }),
  claim: str({ min: 1, max: 1000 }),
});
export type EvidenceInput = Infer<typeof evidenceSchema>;

/** A page proposal. Text only: the renderer escapes it, the checks inspect it. */
export const candidateSchema = obj({
  path,
  title: str({ min: 5, max: 120 }),
  metaDescription: str({ min: 20, max: 320 }),
  h1: str({ min: 5, max: 150 }),
  robots: str({ max: 100 }),
  canonical: str({ min: 8, max: 500 }),
  blocks: arr(obj({
    kind: oneOf(["answer", "section", "example", "faq", "testimonial"]),
    heading: opt(str({ max: 150 })),
    text: str({ min: 1, max: 4000 }),
    claimIds: arr(id, { max: 12 }),
    originalEvidenceIds: opt(arr(id, { max: 12 })),
    style: opt(str({ max: 200 })),
    consentEvidenceId: opt(id),
  }), { min: 1, max: 60 }),
  links: arr(obj({ href: str({ min: 1, max: 500 }), anchor: str({ min: 1, max: 200 }), rel: opt(str({ max: 80 })) }), { max: 60 }),
  cta: obj({ label: str({ min: 2, max: 80 }), href: str({ min: 8, max: 500 }), trackingId: str({ min: 2, max: 60, pattern: /^[a-z0-9-]+$/ }) }),
  assets: arr(obj({ path: str({ min: 1, max: 300 }), alt: str({ max: 300 }), permissionEvidenceId: opt(id) }), { max: 20 }),
  jsonLd: arr(anyObject, { max: 5 }),
});
export type Candidate = Infer<typeof candidateSchema>;

export const VERDICTS = ["PASS", "REVISE", "BLOCK"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const checkResultSchema = obj({
  id: str({ min: 1, max: 80 }),
  verdict: oneOf(VERDICTS),
  detail: str({ max: 2000 }),
  evidence: arr(str({ max: 600 }), { max: 20 }),
});
export type CheckResult = Infer<typeof checkResultSchema>;
export const worst = (vs: Verdict[]): Verdict => (vs.includes("BLOCK") ? "BLOCK" : vs.includes("REVISE") ? "REVISE" : "PASS");

// ── structured outputs of each model role ──
export const directorOutputSchema = obj({
  summary: str({ max: 2000 }),
  assignments: arr(obj({
    type: oneOf(["research_brief", "distribution_plan", "analytics_report"]),
    objective: str({ min: 5, max: 1000 }),
    topic: str({ min: 2, max: 120 }),
    priority: num({ min: 1, max: 5, int: true }),
    capabilityIds: arr(capabilityId, { min: 1, max: 30 }),
    acceptanceChecks: arr(str({ min: 3, max: 300 }), { min: 1, max: 12 }),
  }), { max: 5 }),
});
export const researchOutputSchema = obj({
  topic: str({ min: 2, max: 120 }),
  intent: str({ min: 10, max: 2000 }),
  intentValidated: bool,
  urlMap: arr(obj({ path, decision: oneOf(["create", "improve", "keep"]), reason: str({ max: 600 }) }), { min: 1, max: 20 }),
  proposedPath: path,
  overlapRisks: arr(str({ max: 600 }), { max: 20 }),
  readerQuestions: arr(str({ max: 300 }), { min: 1, max: 20 }),
  requiredTerms: arr(str({ max: 80 }), { max: 12 }),
  claimIds: arr(id, { max: 30 }),
  openQuestions: arr(str({ max: 400 }), { max: 20 }),
  sources: arr(evidenceSchema, { min: 1, max: 30 }),
});
export type Brief = Infer<typeof researchOutputSchema>;
export const technicalOutputSchema = obj({ summary: str({ max: 2000 }), findings: arr(checkResultSchema, { max: 60 }) });
export const qaOutputSchema = obj({ verdict: oneOf(VERDICTS), summary: str({ max: 2000 }), checks: arr(checkResultSchema, { min: 1, max: 60 }) });
export const distributionOutputSchema = obj({
  summary: str({ max: 2000 }),
  prospects: arr(obj({ name: str({ max: 200 }), reason: str({ max: 400 }), sourceId: id }), { max: 30 }),
  drafts: arr(obj({ channel: str({ max: 60 }), subject: str({ max: 200 }), body: str({ max: 3000 }), status: oneOf(["draft_not_sent"]) }), { max: 20 }),
});
export const analyticsOutputSchema = obj({
  summary: str({ max: 3000 }),
  recommendations: arr(obj({ action: str({ max: 400 }), evidence: str({ max: 600 }), confidence: oneOf(["low", "medium", "high"]) }), { max: 20 }),
});

export const analyticsDatasetSchema = obj({
  source: oneOf(["search_console", "ga4"]),
  retrievedAt: str({ min: 10, max: 40 }),
  range: obj({ start: str({ min: 10, max: 10 }), end: str({ min: 10, max: 10 }) }),
  complete: bool,
  synthetic: bool,
  rows: arr(obj({
    date: str({ min: 10, max: 10 }),
    page: opt(str({ max: 500 })),
    query: opt(str({ max: 300 })),
    clicks: opt(num({ min: 0 })),
    impressions: opt(num({ min: 0 })),
    position: opt(num({ min: 0 })),
    organicSessions: opt(num({ min: 0 })),
    ctaClicks: opt(num({ min: 0 })),
    conversions: opt(num({ min: 0 })),
  }), { max: 100_000 }),
});
export type AnalyticsDataset = Infer<typeof analyticsDatasetSchema>;
