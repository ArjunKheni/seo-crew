// What the dashboards show: who is running, what happened, what needs attention.
// Reads the queue database only. No prompts, evidence or lease tokens.
import { ROLE_POLICIES } from "../agents/roles.ts";
import { ROLES, type Candidate, type Role } from "../core/types.ts";
import { iso, redactText } from "../core/util.ts";
import type { Row } from "../db/db.ts";

export interface Reader { all(sql: string, ...p: (string | number)[]): Row[]; get(sql: string, ...p: (string | number)[]): Row | undefined }

function candidate(db: Reader, jobId: string, revision: string): Candidate | null {
  const r = db.get("SELECT content FROM artifacts WHERE job_id = ? AND kind = 'candidate' AND revision_hash = ?", jobId, revision);
  return r ? (JSON.parse(r.content) as Candidate) : null;
}

export type AgentState = "running" | "queued" | "attention" | "idle";

export function snapshot(db: Reader, mode: "fixture" | "live", now: number, contentPrefix = "/blog/", needsArt = false) {
  const setting = (key: string): string | null => db.get("SELECT value FROM settings WHERE key = ?", key)?.value ?? null;
  const text = (s: unknown, max = 200): string => redactText(String(s ?? "")).slice(0, max);
  const target = (spec: string): string => text((JSON.parse(spec) as { targetUrls?: string[] }).targetUrls?.[0] ?? "");

  const agents = ROLES.map((role: Role) => {
    const jobs = db.all("SELECT id, type, state, spec, lease_expires_at, updated_at FROM jobs WHERE role = ? ORDER BY updated_at DESC, rowid DESC", role);
    const n = (...states: string[]) => jobs.filter((j) => states.includes(j.state)).length;
    // A job counts as running only while its worker holds an unexpired lease.
    const live = jobs.find((j) => j.state === "running" && Number(j.lease_expires_at) > now);
    const started = live && db.get("SELECT max(at) at FROM job_events WHERE job_id = ? AND to_state = 'running'", live.id)?.at;
    const queued = n("queued"), attention = n("failed", "needs_attention", "blocked");
    const state: AgentState = live ? "running" : attention ? "attention" : queued ? "queued" : "idle";
    return {
      role, title: ROLE_POLICIES[role].title, usesModel: ROLE_POLICIES[role].usesModel, state,
      job: live ? { id: String(live.id), type: String(live.type), target: target(live.spec), startedAt: iso(Number(started ?? live.updated_at)), leaseExpiresAt: iso(Number(live.lease_expires_at)) } : null,
      queued, completed: n("completed", "verified"), attention,
      lastActivityAt: jobs[0] ? iso(Number(jobs[0].updated_at)) : null,
    };
  });

  const events = db.all("SELECT e.at, e.job_id, e.from_state, e.to_state, e.reason, j.role, j.type FROM job_events e JOIN jobs j ON j.id = e.job_id ORDER BY e.seq DESC LIMIT 40")
    .map((e) => ({ at: iso(Number(e.at)), jobId: String(e.job_id), role: String(e.role), type: String(e.type), from: e.from_state === null ? null : String(e.from_state), to: String(e.to_state), reason: text(e.reason) }));

  const incidents = db.all("SELECT kind, severity, detail, opened_at FROM incidents WHERE resolved_at IS NULL ORDER BY opened_at DESC LIMIT 20")
    .map((i) => ({ kind: String(i.kind), severity: String(i.severity), detail: text(i.detail, 400), openedAt: iso(Number(i.opened_at)) }));

  // Drafts that passed QA and wait for a decision, newest first.
  const drafts = db.all("SELECT id, current_revision, spec, updated_at FROM jobs WHERE type = 'draft_page' AND state = 'awaiting_approval' ORDER BY updated_at DESC LIMIT 12").map((j, i) => {
    const art = i < 6 ? db.get("SELECT content FROM artifacts WHERE job_id = ? AND kind = 'design' AND revision_hash = ? ORDER BY seq DESC LIMIT 1", String(j.id), String(j.current_revision)) : undefined;
    const design = art ? (JSON.parse(art.content) as { preview: string | null }) : null;
    const c = candidate(db, String(j.id), String(j.current_revision));
    const body = (c?.blocks ?? []).map((b) => `${b.heading ? `${b.heading}\n` : ""}${b.text}`).join("\n\n");
    return { jobId: String(j.id), revision: String(j.current_revision), path: c?.path ?? target(j.spec), title: text(c?.h1, 160), description: text(c?.metaDescription, 320), words: body.split(/\s+/).filter(Boolean).length, preview: text(body, 20_000), image: design?.preview && /^[A-Za-z0-9+/=]{1,60000}$/.test(design.preview) ? design.preview : null, imageNote: design || i >= 6 || !needsArt ? "" : "No images yet, so this draft cannot be published.", readyAt: iso(Number(j.updated_at)) };
  });

  // Search Console figures per published page. Position is weighted by impressions.
  const latest = db.get("SELECT dataset, synthetic, range_start, range_end FROM analytics_imports WHERE source = 'search_console' ORDER BY imported_at DESC, rowid DESC LIMIT 1");
  const pages = new Map<string, { clicks: number; impressions: number; weighted: number; queries: Map<string, number> }>();
  const pathOf = (p: string): string => { try { return new URL(p, "https://x.invalid").pathname; } catch { return p; } };
  for (const r of latest ? (JSON.parse(latest.dataset) as { rows: { page?: string; query?: string; clicks?: number; impressions?: number; position?: number }[] }).rows : []) {
    const path = r.page ? pathOf(r.page) : "";
    if (!path.startsWith(contentPrefix) || path === contentPrefix) continue;
    const p = pages.get(path) ?? { clicks: 0, impressions: 0, weighted: 0, queries: new Map<string, number>() };
    const seen = r.position === undefined ? 0 : r.impressions ?? 0;
    p.clicks += r.clicks ?? 0; p.impressions += seen; p.weighted += (r.position ?? 0) * seen;
    if (r.query && seen) p.queries.set(r.query, (p.queries.get(r.query) ?? 0) + seen);
    pages.set(path, p);
  }
  const published = new Map(db.all("SELECT j.id, j.current_revision, r.updated_at, r.target FROM releases r JOIN jobs j ON j.id = r.job_id WHERE r.status = 'verified' ORDER BY r.updated_at DESC LIMIT 200")
    .map((r) => { const c = candidate(db, String(r.id), String(r.current_revision)); return [c?.path ?? "", { title: text(c?.h1, 160), publishedAt: iso(Number(r.updated_at)), dryRun: r.target !== "website" }] as const; }));
  const posts = [...new Set([...published.keys(), ...pages.keys()])].filter(Boolean).map((path) => {
    const p = pages.get(path), mine = published.get(path);
    return {
      path, title: mine?.title ?? null, publishedAt: mine?.publishedAt ?? null, dryRun: mine?.dryRun ?? false,
      clicks: p?.clicks ?? null, impressions: p?.impressions ?? null, position: p?.impressions ? Math.round((p.weighted / p.impressions) * 10) / 10 : null,
      topQuery: p ? text([...p.queries].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "", 120) : "",
    };
  }).sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "") || (b.impressions ?? 0) - (a.impressions ?? 0)).slice(0, 100);

  return {
    drafts, posts, search: latest ? { from: String(latest.range_start), to: String(latest.range_end), synthetic: !!latest.synthetic } : null,
    version: 1 as const, generatedAt: iso(now), mode,
    paused: setting("paused") === "1", lastTick: setting("last_tick"),
    modelSpendUsd: Number(db.get("SELECT coalesce(sum(coalesce(actual_usd, reserved_usd)), 0) s FROM spend")!.s),
    states: Object.fromEntries(db.all("SELECT state, count(*) n FROM jobs GROUP BY state").map((r) => [String(r.state), Number(r.n)])),
    agents, events, incidents,
  };
}
export type Snapshot = ReturnType<typeof snapshot>;
