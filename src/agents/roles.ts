import type { JobType, Role } from "../core/types.ts";
import { Rejected } from "../core/util.ts";

export const TOOLS = ["opportunities", "analytics_summary", "incidents", "product_facts", "search_evidence", "site_inventory", "site_snapshot", "check_results", "deployment_history", "brief", "assets", "qa_feedback", "approved_content", "campaign_goals", "analytics_datasets", "candidate"] as const;
export type Tool = (typeof TOOLS)[number];

export interface RolePolicy { title: string; usesModel: boolean; jobTypes: JobType[]; actions: string[]; tools: Tool[] }

/** The whole permission model. Anything not listed is refused. */
export const ROLE_POLICIES: Record<Role, RolePolicy> = {
  director: { title: "SEO Director", usesModel: true, jobTypes: ["director_plan"], actions: ["read_data", "propose_jobs"], tools: ["opportunities", "analytics_summary", "incidents"] },
  research: { title: "Research & Strategy", usesModel: true, jobTypes: ["research_brief"], actions: ["read_data", "write_research"], tools: ["product_facts", "search_evidence", "site_inventory"] },
  technical: { title: "Technical SEO", usesModel: true, jobTypes: ["technical_review", "availability_check", "directives_check", "weekly_crawl"], actions: ["read_data", "write_findings", "check_site"], tools: ["candidate", "site_snapshot", "check_results", "deployment_history"] },
  content: { title: "Content & On-Page", usesModel: true, jobTypes: ["draft_page"], actions: ["read_data", "write_draft"], tools: ["brief", "product_facts", "assets", "qa_feedback"] },
  distribution: { title: "Distribution & Authority", usesModel: true, jobTypes: ["distribution_plan"], actions: ["read_data", "write_research"], tools: ["approved_content", "campaign_goals"] },
  analytics: { title: "Analytics & Growth", usesModel: true, jobTypes: ["analytics_daily", "analytics_report"], actions: ["read_data", "import_analytics", "write_research"], tools: ["analytics_datasets", "analytics_summary", "deployment_history"] },
  qa: { title: "Independent QA Lead", usesModel: true, jobTypes: ["qa_review"], actions: ["read_data", "record_qa"], tools: ["brief", "product_facts", "candidate", "check_results", "site_inventory"] },
  designer: { title: "Design & Images", usesModel: false, jobTypes: ["design_assets"], actions: ["read_data", "write_design"], tools: [] },
  release_runner: { title: "Release Runner", usesModel: false, jobTypes: ["release"], actions: ["read_data", "apply_release"], tools: [] },
};

/** Job types that always call a model. Others run in code; QA and technical add model judgment when one is available. */
export const MODEL_JOB_TYPES: JobType[] = ["director_plan", "research_brief", "draft_page", "qa_review", "distribution_plan", "analytics_report"];

export function assertRoleMay(role: Role, type: JobType, actions: readonly string[]): void {
  const p = ROLE_POLICIES[role];
  if (!p.jobTypes.includes(type)) throw new Rejected("forbidden", `role ${role} cannot run ${type}`);
  const extra = actions.filter((a) => !p.actions.includes(a));
  if (extra.length) throw new Rejected("forbidden", `role ${role} cannot be granted ${extra.join(", ")}`);
}
