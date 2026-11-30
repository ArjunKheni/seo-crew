// Publish and reject requests made on a dashboard. The dashboard only asks; this
// host signs with the dashboard key and the normal approval gate decides.
import { readFileSync } from "node:fs";
import type { App } from "../app.ts";
import { resolvePath } from "../core/config.ts";
import { errorText, redactText } from "../core/util.ts";
import { signApproval } from "../workflow/approvals.ts";

export interface Command { id: number; action: string; job_id: string; revision: string; reason?: string; via?: string }
export interface CommandResult { id: number; ok: boolean; message: string }

export function runCommand(app: App, c: Command): CommandResult {
  const a = app.config.dashboard;
  try {
    if (!a?.keyFile || !a.approverId) throw new Error("this host has no dashboard publishing key configured (view only)");
    if (c.action !== "publish" && c.action !== "reject") throw new Error("unknown action");
    const decision = c.action === "publish" ? "approve" : "reject";
    // The revision the owner saw: a draft that changed since is refused by the gate.
    const draft = app.approvals.draft(String(c.job_id), a.approverId, String(c.revision), decision, decision === "reject" ? c.reason?.slice(0, 600) || `sent back from the ${c.via ?? "dashboard"}` : undefined);
    app.approvals.record(signApproval(draft, readFileSync(resolvePath(a.keyFile), "utf8")));
    return { id: c.id, ok: true, message: decision === "approve" ? "approved; publishing" : "sent back for changes" };
  } catch (e) { return { id: c.id, ok: false, message: redactText(errorText(e)).slice(0, 300) }; }
}
