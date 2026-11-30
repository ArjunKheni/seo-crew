// The GitHub dashboard: a PRIVATE repository in your own account whose README
// shows the team, rankings and incidents, with one issue per draft awaiting you.
// It uses your own `gh` sign-in, so this project never sees or stores a token.
// A repository that is not private is never written to.
import { spawn } from "node:child_process";
import type { App } from "../app.ts";
import { errorText, hashOf, redactText } from "../core/util.ts";
import { runCommand } from "../status/commands.ts";
import { dashboardData, type DashboardData } from "./data.ts";
import { teamSvg } from "./teamsvg.ts";

/** One GitHub REST call. Resolves to null on 404. */
export type GitHubApi = (method: "GET" | "POST" | "PUT" | "PATCH", path: string, body?: unknown) => Promise<any>;

export const ghApi: GitHubApi = (method, path, body) => new Promise((resolve, reject) => {
  const child = spawn("gh", ["api", "--method", method, path, ...(body === undefined ? [] : ["--input", "-"])], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = "";
  const timer = setTimeout(() => child.kill(), 30_000);
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  child.on("error", (e) => { clearTimeout(timer); reject(new Error(`could not run the GitHub CLI (https://cli.github.com): ${e.message}`)); });
  child.on("close", (code) => {
    clearTimeout(timer);
    if (code === 0) return resolve(out.trim() ? JSON.parse(out) : {});
    if (/HTTP 404/.test(err)) return resolve(null);
    reject(new Error(redactText(`gh api ${method} ${path} failed: ${err.trim().slice(0, 300) || `exit ${code}`}`)));
  });
  child.stdin.end(body === undefined ? "" : JSON.stringify(body));
});

const MARKER = ".seo-crew-dashboard";
const LABEL = "seo-crew-draft";
/** Text from agents and search data is shown as text: no markup, links or mentions. */
export const cell = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim().replace(/[&<>@#|[\]`*_~\\]|:\/\//g, (m) => (m === "://" ? "&#58;//" : `&#${m.charCodeAt(0)};`)) || "—";
export const fenced = (s: string): string => { const fence = "`".repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${fence}text\n${s}\n${fence}`; };

export function readme(d: DashboardData, repo: string): string {
  const rows = (list: string[][]) => list.map((r) => `| ${r.join(" | ")} |`).join("\n");
  return `# ${cell(d.site.name)} · SEO team

${d.mode === "fixture" ? "> **Sample data.** Scripted agents and synthetic numbers, not your results.\n\n" : ""}This repository is private. Keep it that way: it holds your drafts and search data.

![The nine agents and what each is doing](team.svg)

## Waiting for your decision

${d.drafts.length ? `Open the [draft issues](https://github.com/${repo}/issues?q=is%3Aopen+label%3A${LABEL}). ${d.publishing ? "Comment `/publish <code>` or `/reject <code> reason` on the issue." : "Publishing from GitHub is off (view only)."}\n\n| Draft | Page | Words |\n|---|---|---|\n${rows(d.drafts.map((x) => [cell(x.title), cell(x.path), String(x.words)]))}` : "Nothing is waiting."}

## Search rankings

${d.search ? `Search Console, ${d.search.from} to ${d.search.to}${d.search.synthetic ? " · **sample numbers, not real**" : ""}. Position is the average place in results; lower is better.` : "No search data yet."}

${d.posts.length ? `| Page | Position | Impressions | Clicks | Top search |\n|---|---|---|---|---|\n${rows(d.posts.slice(0, 40).map((p) => [cell((p.title || p.path) + (p.dryRun ? " (test run)" : "")), cell(p.position), cell(p.impressions), cell(p.clicks), cell(p.topQuery)]))}` : ""}

## Open incidents

${d.incidents.length ? `| Severity | Detail |\n|---|---|\n${rows(d.incidents.map((i) => [cell(i.severity), cell(i.detail)]))}` : "None."}

## Recent activity

| Time (UTC) | Agent | What happened |
|---|---|---|
${rows(d.events.slice(0, 15).map((e) => [e.at.slice(0, 16).replace("T", " "), cell(d.agents.find((a) => a.role === e.role)?.title ?? e.role), cell(`${e.type.replace(/_/g, " ")} → ${e.to.replace(/_/g, " ")}`)])) || "| — | — | Nothing yet |"}

---
Model spend so far: $${d.modelSpendUsd.toFixed(2)} · ${d.paused ? "**Paused**" : "Running"} · Updated ${d.generatedAt.slice(0, 16).replace("T", " ")} UTC
`;
}

export interface SyncReport { repo: string; created: boolean; updated: string[]; commands: string[] }

export class GitHubDashboard {
  app: App; api: GitHubApi;
  constructor(app: App, api: GitHubApi = ghApi) { this.app = app; this.api = api; }

  private async login(): Promise<string> {
    const me = await this.api("GET", "user");
    if (!me?.login) throw new Error("not signed in to GitHub: run `gh auth login`");
    return String(me.login);
  }

  /** Finds or creates the repository, and refuses anything that is not private and ours. */
  async ensureRepo(): Promise<{ repo: string; login: string; created: boolean }> {
    const login = await this.login();
    const repo = this.app.config.dashboard?.github.repo || `${login}/${this.app.config.site.id}-seo-dashboard`;
    const [owner, name] = repo.split("/") as [string, string];
    let info = await this.api("GET", `repos/${repo}`);
    let created = false;
    if (!info) {
      const where = owner.toLowerCase() === login.toLowerCase() ? "user/repos" : `orgs/${owner}/repos`;
      info = await this.api("POST", where, { name, private: true, auto_init: true, has_wiki: false, has_projects: false, description: `Private SEO dashboard for ${this.app.config.site.name} (SEO Crew)` });
      created = true;
    }
    if (info?.private !== true) throw new Error(`${repo} is not private; nothing was written to it`);
    if (created) await this.put(repo, MARKER, "Created by SEO Crew. Keep this repository private.\n");
    else if (!(await this.api("GET", `repos/${repo}/contents/${MARKER}`))) throw new Error(`${repo} already exists and was not created by SEO Crew; choose another name in dashboard.github.repo`);
    return { repo, login, created };
  }

  private async put(repo: string, path: string, content: string | Buffer): Promise<void> {
    const before = await this.api("GET", `repos/${repo}/contents/${path}`);
    await this.api("PUT", `repos/${repo}/contents/${path}`, { message: `Update ${path}`, content: Buffer.from(content).toString("base64"), ...(before?.sha ? { sha: before.sha } : {}) });
  }

  private tracked(): { jobId: string; number: number; revision: string }[] {
    return this.app.db.all("SELECT key, value FROM settings WHERE key LIKE 'github_issue:%'").map((r) => ({ jobId: String(r.key).slice("github_issue:".length), ...JSON.parse(r.value) }));
  }

  /**
   * Carries out /publish and /reject comments. A comment counts only if an
   * allowed person wrote it, it was never edited, and it quotes the revision
   * that is still current. Each comment is acted on at most once.
   */
  private async takeCommands(repo: string, login: string): Promise<string[]> {
    const configured = this.app.config.dashboard?.github.owners ?? [];
    const owners = (configured.length ? configured : [login]).map((o) => o.toLowerCase());
    const done: string[] = [];
    for (const issue of this.tracked()) {
      const comments = ((await this.api("GET", `repos/${repo}/issues/${issue.number}/comments?per_page=100`)) ?? []) as any[];
      for (const c of comments) {
        const m = /^\/(publish|reject)[ \t]+([a-f0-9]{12,64})(?:[ \t]+([^\r\n]*))?[ \t]*(?:\r?\n|$)/.exec(String(c.body ?? ""));
        const key = `github_comment:${Number(c.id)}`;
        if (!m || this.app.db.setting(key)) continue;
        if (c.user?.type !== "User" || !owners.includes(String(c.user?.login).toLowerCase())) continue;
        this.app.db.setSetting(key, "seen");
        const refusal = c.created_at !== c.updated_at ? "the comment was edited; post a new one"
          : !issue.revision.startsWith(m[2]!) ? "that code is for a different revision of this draft" : null;
        const r = refusal ? { ok: false, message: refusal }
          : runCommand(this.app, { id: Number(c.id), action: m[1]!, job_id: issue.jobId, revision: issue.revision, reason: m[3], via: "GitHub dashboard" });
        this.app.db.audit(`github:${c.user.login}`, "dashboard.command", issue.jobId, { action: m[1], ok: r.ok });
        await this.api("POST", `repos/${repo}/issues/${issue.number}/comments`, { body: r.ok ? `Done: ${cell(r.message)}.` : `Not done: ${cell(r.message)}.` });
        done.push(`${m[1]} ${issue.jobId}: ${r.message}`);
      }
    }
    return done;
  }

  private async syncIssues(repo: string, d: DashboardData): Promise<void> {
    const open = new Map(this.tracked().map((t) => [t.jobId, t]));
    for (const [jobId, t] of open) {
      const draft = d.drafts.find((x) => x.jobId === jobId && x.revision === t.revision);
      // Drafts beyond the snapshot's list are still waiting; leave their issues alone.
      const job = this.app.jobs.get(jobId);
      if (draft || (job.state === "awaiting_approval" && job.currentRevision === t.revision)) continue;
      await this.api("POST", `repos/${repo}/issues/${t.number}/comments`, { body: `Closing: this revision is now "${job.state.replace(/_/g, " ")}".` });
      await this.api("PATCH", `repos/${repo}/issues/${t.number}`, { state: "closed" });
      this.app.db.run("DELETE FROM settings WHERE key = ?", `github_issue:${jobId}`);
      open.delete(jobId);
    }
    for (const x of d.drafts) {
      if (open.has(x.jobId)) continue;
      const code = x.revision.slice(0, 12);
      let picture = "";
      if (x.image) {
        await this.put(repo, `previews/${code}.webp`, Buffer.from(x.image, "base64"));
        picture = `![Banner preview](https://github.com/${repo}/blob/HEAD/previews/${code}.webp?raw=true)\n\n`;
      }
      const how = d.publishing
        ? `To publish exactly this revision, comment:\n\n\`\`\`\n/publish ${code}\n\`\`\`\n\nTo send it back, comment \`/reject ${code} your reason\`.`
        : "Publishing from GitHub is off (view only). See docs/dashboard.md to turn it on.";
      const issue = await this.api("POST", `repos/${repo}/issues`, { title: `Draft: ${x.title.replace(/@/g, "(at)").slice(0, 120)}`, labels: [LABEL],
        body: `${picture}**Page:** ${cell(x.path)}  \n**Words:** ${x.words} · passed quality review  \n**Description:** ${cell(x.description)}\n\n${how}\n\n<details><summary>Read the draft</summary>\n\n${fenced(x.preview.slice(0, 20_000))}\n\n</details>\n` });
      this.app.db.setSetting(`github_issue:${x.jobId}`, JSON.stringify({ number: Number(issue.number), revision: x.revision }));
    }
  }

  async sync(): Promise<SyncReport> {
    const { repo, login, created } = await this.ensureRepo();
    const commands = await this.takeCommands(repo, login);
    const d = dashboardData(this.app);
    const files: [string, string, unknown][] = [
      // The third value decides whether the file changed; clock-only changes do not count.
      ["team.svg", teamSvg(d), d.agents.map((a) => [a.state, a.completed, a.queued, a.attention])],
      ["README.md", readme(d, repo), readme({ ...d, generatedAt: "" }, repo)],
    ];
    const updated: string[] = [];
    for (const [path, content, fingerprint] of files) {
      const key = `github_file:${repo}:${path}`, hash = hashOf(fingerprint);
      if (!created && this.app.db.setting(key) === hash) continue;
      await this.put(repo, path, content);
      this.app.db.setSetting(key, hash);
      updated.push(path);
    }
    await this.syncIssues(repo, d);
    return { repo, created, updated, commands };
  }

  /** Syncs until told to stop. A failure is reported and tried again next time. */
  async watch(everyMs: number, log: (s: string) => void, wait: (ms: number) => Promise<boolean>): Promise<void> {
    do {
      try {
        const r = await this.sync();
        for (const c of r.commands) log(`dashboard: ${c}`);
        if (r.updated.length) log(`dashboard: updated ${r.updated.join(", ")} in ${r.repo}`);
      } catch (e) { log(`dashboard sync failed: ${errorText(e)}`); }
    } while (await wait(everyMs));
  }
}
