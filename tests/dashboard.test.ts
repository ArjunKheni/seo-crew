// The dashboards: private by default, and no action without the owner.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { dashboardData } from "../src/dashboard/data.ts";
import { cell, fenced, GitHubDashboard, readme, type GitHubApi } from "../src/dashboard/github.ts";
import { startDashboard } from "../src/dashboard/server.ts";
import { teamSvg } from "../src/dashboard/teamsvg.ts";
import { makeApp, owner, tempDir, testConfig, toAwaitingApproval } from "./helpers.ts";

function config(publishing = true) {
  const dir = tempDir();
  writeFileSync(join(dir, "key.pem"), owner.privateKeyPem);
  return testConfig((c) => { if (publishing) { c.dashboard!.approverId = "test-owner"; c.dashboard!.keyFile = join(dir, "key.pem"); } });
}

/** A stand-in for GitHub that remembers repositories, files, issues and comments. */
function fakeGitHub(o: { private?: boolean; exists?: boolean; marker?: boolean } = {}) {
  const files = new Map<string, string>(), issues: any[] = [], comments = new Map<number, any[]>(), writes: string[] = [];
  let repo: { private: boolean } | null = o.exists ? { private: o.private ?? true } : null;
  if (o.marker) files.set(".seo-crew-dashboard", "x");
  let nextComment = 1000;
  const add = (issue: number, body: string, user = "me", extra: Record<string, unknown> = {}) => {
    const c = { id: ++nextComment, body, user: { login: user, type: "User" }, created_at: "t1", updated_at: "t1", ...extra };
    comments.set(issue, [...(comments.get(issue) ?? []), c]);
  };
  const api: GitHubApi = async (method, path, body: any) => {
    if (method !== "GET") writes.push(`${method} ${path}`);
    if (path === "user") return { login: "me" };
    if (path === "user/repos") { assert.equal(body.private, true); repo = { private: o.private ?? true }; return repo; }
    if (/^repos\/me\/[^/]+$/.test(path)) return repo;
    const file = /\/contents\/(.+)$/.exec(path)?.[1];
    if (file) {
      if (method === "GET") return files.has(file) ? { sha: "s" } : null;
      files.set(file, Buffer.from(body.content, "base64").toString()); return {};
    }
    const c = /\/issues\/(\d+)\/comments/.exec(path);
    if (c) { if (method === "GET") return comments.get(Number(c[1])) ?? []; add(Number(c[1]), body.body); return {}; }
    if (path.endsWith("/issues")) { issues.push({ number: issues.length + 1, state: "open", ...body }); return issues.at(-1); }
    const i = /\/issues\/(\d+)$/.exec(path);
    if (i) { Object.assign(issues[Number(i[1]) - 1], body); return {}; }
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { api, files, issues, comments, writes, add };
}

test("the GitHub dashboard creates a private repository, fills it and opens one issue per draft", async () => {
  const rig = await makeApp({ config: config() });
  const c = await toAwaitingApproval(rig);
  const gh = fakeGitHub();
  const mirror = new GitHubDashboard(rig.app, gh.api);
  const first = await mirror.sync();
  assert.deepEqual([first.repo, first.created], ["me/sproutlog-seo-dashboard", true]);
  assert.ok(gh.files.get("README.md")!.includes("Sample data"));
  assert.ok(gh.files.get("team.svg")!.startsWith("<svg"));
  assert.equal(gh.issues.length, 1);
  assert.ok(gh.issues[0].body.includes(`/publish ${c.currentRevision!.slice(0, 12)}`));
  const before = gh.writes.length;
  rig.clock.advance(60_000);
  assert.deepEqual((await mirror.sync()).updated, [], "a later clock alone changes nothing");
  assert.equal(gh.writes.length, before);
});

test("a repository that is public, or not ours, is never written to", async () => {
  const rig = await makeApp({ config: config() });
  for (const o of [{ exists: true, private: false, marker: true }, { exists: true, private: true, marker: false }, { exists: false, private: false }]) {
    const gh = fakeGitHub(o);
    await assert.rejects(new GitHubDashboard(rig.app, gh.api).sync(), /not private|not created by SEO Crew/);
    assert.deepEqual(gh.writes.filter((w) => w !== "POST user/repos"), []);
  }
});

test("only the owner's unedited comment quoting the current revision publishes, once", async () => {
  const rig = await makeApp({ config: config() });
  const c = await toAwaitingApproval(rig);
  const gh = fakeGitHub();
  const mirror = new GitHubDashboard(rig.app, gh.api);
  await mirror.sync();
  const code = c.currentRevision!.slice(0, 12);
  gh.add(1, `/publish ${code}`, "stranger");
  gh.add(1, `/publish ${code}`, "me", { user: { login: "me", type: "Bot" } });
  gh.add(1, `/publish ${code}`, "me", { updated_at: "t2" });
  gh.add(1, `/publish ${"0".repeat(12)}`);
  gh.add(1, `please /publish ${code}`);
  gh.add(1, "/publish");
  await mirror.sync();
  assert.equal(rig.app.jobs.get(c.id).state, "awaiting_approval");
  gh.add(1, `/publish ${code}`);
  const r = await mirror.sync();
  assert.equal(r.commands.length, 1);
  assert.equal(rig.app.jobs.get(c.id).state, "approved");
  assert.equal(gh.issues[0].state, "closed");
  assert.deepEqual((await mirror.sync()).commands, []);
});

test("a view-only dashboard cannot publish, and a comment can send a draft back", async () => {
  const viewOnly = await makeApp({ config: config(false) });
  const a = await toAwaitingApproval(viewOnly);
  const gh = fakeGitHub();
  const mirror = new GitHubDashboard(viewOnly.app, gh.api);
  await mirror.sync();
  assert.match(gh.issues[0].body, /view only/);
  gh.add(1, `/publish ${a.currentRevision!.slice(0, 12)}`);
  await mirror.sync();
  assert.equal(viewOnly.app.jobs.get(a.id).state, "awaiting_approval");

  const rig = await makeApp({ config: config() });
  const b = await toAwaitingApproval(rig);
  const other = fakeGitHub();
  const m = new GitHubDashboard(rig.app, other.api);
  await m.sync();
  other.add(1, `/reject ${b.currentRevision!.slice(0, 12)} the example is unclear`);
  await m.sync();
  assert.equal(rig.app.jobs.get(b.id).state, "queued", "back to the writer");
  assert.ok(rig.app.db.get("SELECT 1 FROM job_events WHERE job_id = ? AND reason LIKE ?", b.id, "%the example is unclear%"));
});

test("agent and search text cannot inject markup or mentions into the dashboard", async () => {
  const out = cell("@octocat <img src=x> [a](https://bad.example) | `b`");
  assert.ok(!/@|<|\]\(|\||`|https:\/\//.test(out));
  assert.ok(fenced("a ``` b").startsWith("````text"));
  const rig = await makeApp();
  await toAwaitingApproval(rig);
  const d = dashboardData(rig.app);
  d.incidents.push({ kind: "k", severity: "warning", detail: "@everyone <script>", openedAt: d.generatedAt });
  assert.ok(!/@everyone|<script>/.test(readme(d, "me/r")));
  d.agents[0]!.title = "<x>";
  assert.ok(!teamSvg(d).includes("<x>"));
});

test("the local dashboard needs its token and its own host name", async () => {
  const rig = await makeApp({ config: config() });
  const c = await toAwaitingApproval(rig);
  const s = await startDashboard(() => rig.app, 0);
  const call = (path: string, headers: Record<string, string> = {}, body?: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
    const r = request({ host: "127.0.0.1", port: s.port, path, method: body ? "POST" : "GET", headers }, (res) => { let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => resolve({ status: res.statusCode!, body: t })); });
    r.on("error", reject); r.end(body);
  });
  try {
    const auth = { "x-seo-crew-token": s.token };
    const command = JSON.stringify({ action: "publish", jobId: c.id, revision: c.currentRevision });
    const page = await call("/");
    assert.equal(page.status, 200);
    assert.ok(!page.body.includes(s.token) && !page.body.includes(c.id), "the page itself holds no data");
    assert.equal((await call("/api/status")).status, 401);
    assert.equal((await call("/api/status", { "x-seo-crew-token": "x".repeat(s.token.length) })).status, 401);
    assert.equal((await call("/api/status", { ...auth, host: "evil.example" })).status, 403);
    assert.equal((await call("/api/command", { "content-type": "application/json" }, command)).status, 401);
    assert.equal(rig.app.jobs.get(c.id).state, "awaiting_approval");
    assert.equal(JSON.parse((await call("/api/status", auth)).body).drafts.length, 1);
    assert.equal((await call("/api/command", { ...auth, "content-type": "application/json" }, command)).status, 200);
    assert.equal(rig.app.jobs.get(c.id).state, "approved");
  } finally { await s.stop(); }
});
