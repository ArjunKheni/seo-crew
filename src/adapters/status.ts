import { existsSync } from "node:fs";
import { resolvePath, type Config } from "../core/config.ts";

export interface AdapterStatus { name: string; state: "fixture" | "live" | "disabled"; detail: string }

/** Each live adapter turns on only when its own configuration is complete. */
export function adapterStatuses(config: Config, env: NodeJS.ProcessEnv = process.env, sdkInstalled = true): AdapterStatus[] {
  const fx = config.mode === "fixture";
  const s = (name: string, missing: string[], liveDetail: string, fixtureDetail: string): AdapterStatus =>
    fx ? { name, state: "fixture", detail: fixtureDetail }
      : missing.length ? { name, state: "disabled", detail: `missing: ${missing.join(", ")}` }
        : { name, state: "live", detail: liveDetail };
  const file = (p: string, label: string) => (!p ? [label] : existsSync(resolvePath(p)) ? [] : [`${label} (file not found)`]);
  const a = config.analytics, m = config.liveModel;
  const evidence = existsSync(resolvePath(config.productEvidenceFile || "missing"));
  return [
    s("claude", [...(m.enabled ? [] : ["liveModel.enabled"]), ...(m.model ? [] : ["liveModel.model"]), ...(m.spendBudgetUsd > 0 && m.perJobMaxUsd > 0 ? [] : ["spend budget"]), ...(env.ANTHROPIC_API_KEY ? [] : ["ANTHROPIC_API_KEY"]), ...(sdkInstalled ? [] : ["@anthropic-ai/claude-agent-sdk"]), ...(evidence ? [] : ["productEvidenceFile"])], `Agent SDK, model ${m.model} (configured; not called until a job runs)`, "scripted fixture agents; no model is called"),
    s("search_console", [...(a.searchConsole.property ? [] : ["analytics.searchConsole.property"]), ...file(a.searchConsole.credentialsFile, "analytics.searchConsole.credentialsFile")], "read-only scope (configured; access not yet proven)", "synthetic dataset"),
    s("ga4", [...(a.ga4.propertyId ? [] : ["analytics.ga4.propertyId"]), ...file(a.ga4.credentialsFile, "analytics.ga4.credentialsFile")], `read-only scope (configured; access not yet proven)${a.ga4.ctaClickEvent ? "" : "; no ctaClickEvent, so call-to-action clicks stay unknown"}`, "synthetic dataset"),
    s("site", config.site.url ? [] : ["site.url"], `GET only, ${config.site.url}`, "local HTML snapshot"),
    { name: "release", state: config.release.target === "simulator" ? "fixture" : config.release.target === "website" ? (config.release.website?.push ? "live" : "fixture") : "disabled", detail: config.release.target === "simulator" ? "simulator: writes to the data folder, never to the website" : config.release.target === "website" ? (config.release.website?.push ? "website: commits and pushes to the website repository" : "website dry run: commits locally, pushes nothing") : "no release target; see docs/publishing.md" },
    { name: "alerts", state: config.alerts.webhookUrlEnv && env[config.alerts.webhookUrlEnv] ? "live" : "fixture", detail: config.alerts.webhookUrlEnv && env[config.alerts.webhookUrlEnv] ? "local file and webhook" : "local file only" },
    { name: "approvals", state: config.approvers.length ? (config.approvers.every((x) => x.simulated) ? "fixture" : "live") : "disabled", detail: config.approvers.length ? config.approvers.map((x) => `${x.id}${x.simulated ? " (simulated)" : ""}`).join(", ") : "no approver key configured; nothing can be approved" },
  ];
}
