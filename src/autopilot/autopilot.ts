// Publishes passed drafts without a person, up to a daily number, and keeps the
// pipeline fed from the topic list. It signs with its own key through the same
// approval gate as the owner, so every QA, scope and release check still applies.
// Anything that looks wrong makes it hold rather than publish.
import { readFileSync } from "node:fs";
import type { App } from "../app.ts";
import { resolvePath } from "../core/config.ts";
import type { Job } from "../core/types.ts";
import { DAY, errorText, iso } from "../core/util.ts";
import { spec } from "../pipeline/specs.ts";
import { signApproval } from "../workflow/approvals.ts";

export interface AutopilotReport { held: string | null; published: string[]; started: string[]; skipped: string[] }

const dayStart = (now: number) => Math.floor(now / DAY) * DAY;
export const readTopics = (file: string): string[] =>
  [...new Set(readFileSync(resolvePath(file), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")))];
const wordCount = (app: App, j: Job) => app.wf.candidate(j.id, j.currentRevision!).content.blocks.map((b) => b.text).join(" ").split(/\s+/).filter(Boolean).length;

/** Why nothing may be published right now, or null. */
export function holdReason(app: App): string | null {
  const a = app.config.autopilot;
  if (!a?.enabled) return "autopilot is off";
  if (app.db.paused) return "the system is paused";
  const bad = app.db.get("SELECT kind FROM incidents WHERE resolved_at IS NULL AND severity = 'critical' LIMIT 1");
  if (bad) return `open critical incident (${bad.kind})`;
  const blocked = app.db.get("SELECT count(*) n FROM qa_records WHERE verdict = 'BLOCK' AND at >= ?", dayStart(app.db.clock.now()))!.n as number;
  if (blocked >= a.maxBlocksPerDay) return `QA blocked ${blocked} drafts today; review them before more is published`;
  return null;
}

export function autopilotTick(app: App): AutopilotReport {
  const report: AutopilotReport = { held: holdReason(app), published: [], started: [], skipped: [] };
  const a = app.config.autopilot;
  if (!a || report.held) return report;
  const now = app.db.clock.now(), today = dayStart(now);
  const mine = app.db.get("SELECT count(*) n FROM approvals WHERE approver_id = ? AND decision = 'approve' AND signed_at >= ?", a.approverId, today)!.n as number;
  // Spread the day's posts out: one slot opens every 24/perDay hours.
  const open = Math.min(a.perDay, Math.floor((now - today) / (DAY / a.perDay)) + 1);

  if (mine < open) {
    for (const j of app.jobs.list({ type: "draft_page", state: "awaiting_approval" })) {
      const words = wordCount(app, j);
      if (words < a.minWords) { report.skipped.push(`${j.id}: ${words} words, needs ${a.minWords}`); continue; }
      const qa = app.wf.qaPassed(j.id, j.currentRevision!);
      if (!qa) continue;
      if (app.config.release.target === "website" && !app.db.get("SELECT 1 FROM artifacts WHERE job_id = ? AND kind = 'design' AND revision_hash = ?", j.id, j.currentRevision!)) { report.skipped.push(`${j.id}: no images yet`); continue; }
      // A real publish needs a real reviewer, not the scripted one.
      if (app.releases.target && !app.releases.target.acceptsSimulatedApprovals && qa.runtime !== "claude") { report.skipped.push(`${j.id}: not reviewed by a live model`); continue; }
      try {
        const key = readFileSync(resolvePath(a.keyFile), "utf8");
        app.approvals.record(signApproval(app.approvals.draft(j.id, a.approverId, j.currentRevision!, "approve"), key));
        report.published.push(j.id);
        break; // one per tick
      } catch (e) { report.skipped.push(`${j.id}: ${errorText(e)}`); }
    }
  }

  // Start enough research to fill today's remaining slots, without piling up drafts.
  const inFlight = app.db.get("SELECT count(*) n FROM jobs WHERE (type IN ('research_brief','draft_page') AND state IN ('queued','running','proposed','qa_pending','qa_passed','awaiting_approval','revise'))")!.n as number;
  const startedToday = app.db.get("SELECT count(*) n FROM jobs WHERE type = 'research_brief' AND dedup_key LIKE ? AND created_at >= ?", `${app.config.site.id}:autopilot:%`, today)!.n as number;
  // A few spare attempts cover drafts that QA turns down.
  let room = Math.min(a.perDay - mine - report.published.length - inFlight, a.perDay + a.maxBlocksPerDay - startedToday);
  if (room > 0 && !app.models.blockedReason()) {
    let left = 0;
    for (const topic of readTopics(a.topicsFile)) {
      const dedupKey = `${app.config.site.id}:autopilot:${topic.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      if (app.db.get("SELECT 1 FROM jobs WHERE dedup_key = ?", dedupKey)) continue;
      left++;
      if (room <= 0) continue;
      app.jobs.enqueue(spec(app.config, "research_brief", { objective: `Research the topic "${topic}" and write a brief for a new post`, inputs: { topic }, dedupKey }), "autopilot");
      report.started.push(topic); room--;
    }
    if (left < a.perDay) app.wf.incident(`topics:${iso(now).slice(0, 10)}`, "topics_running_out", "warning", `${left - report.started.length} unused topics left; add more to ${a.topicsFile}`);
  }
  return report;
}
