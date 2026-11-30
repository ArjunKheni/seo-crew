// The website publisher against a real throwaway repository, with a stand-in build.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { renderPage } from "../src/checks/render.ts";
import type { Candidate } from "../src/core/types.ts";
import { WebsiteTarget } from "../src/release/website.ts";
import { resolvePath } from "../src/core/config.ts";
import { rehearsalRelease, starterSiteInstalled } from "../src/setup/rehearsal.ts";
import { makeApp, sign, tempDir, testConfig, toAwaitingApproval } from "./helpers.ts";

const page = JSON.parse(readFileSync(resolvePath("fixtures/drafts/page-v2.json"), "utf8").replaceAll("{{SITE}}", "https://sproutlog.example").replaceAll("{{CTA_URL}}", "https://sproutlog.example/signup/")) as Candidate;
const request = (key: string) => ({ idempotencyKey: key, path: page.path, revisionHash: "a".repeat(64), html: renderPage(page, "a".repeat(64)), candidate: page });

function rig(fail = false) {
  const root = tempDir(), sourceDir = join(root, "site"), repoDir = join(root, "published");
  mkdirSync(join(sourceDir, "content"), { recursive: true });
  mkdirSync(repoDir);
  const git = (...a: string[]) => execFileSync("git", ["-C", repoDir, ...a], { encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null" } }).trim();
  git("init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.invalid"], ["commit.gpgsign", "false"]]) git("config", k!, v!);
  const target = new WebsiteTarget({ sourceDir, repoDir, siteUrl: "https://sproutlog.example", contentPrefix: "/blog/", category: "Guides", contentDir: "content/posts", outputDir: "dist", buildCommand: ["node", "build.mjs"], images: "off", push: false, liveWaitMs: 0,
    build: async () => {
      if (fail) throw new Error("build broke");
      mkdirSync(join(sourceDir, "dist", page.path), { recursive: true });
      writeFileSync(join(sourceDir, "dist", page.path, "index.html"), "built");
    } });
  return { target, repoDir, sourceDir, git };
}

test("publishes into a repository with no commits yet, once per request", async () => {
  const { target, git } = rig();
  assert.deepEqual(await target.lookup("k1"), { status: "absent" });
  const first = await target.apply(request("k1"), AbortSignal.timeout(20_000));
  const second = await target.apply(request("k1"), AbortSignal.timeout(20_000));
  assert.equal(first.deploymentId, second.deploymentId);
  assert.equal(git("rev-list", "--count", "HEAD"), "1");
  assert.equal((await target.fetchLive(page.path)).body, "built");
});

test("a failed build leaves both folders as they were", async () => {
  const { target, git, sourceDir } = rig(true);
  await assert.rejects(target.apply(request("k2"), AbortSignal.timeout(20_000)), /build broke/);
  assert.equal(git("status", "--porcelain"), "");
  assert.throws(() => readFileSync(join(sourceDir, "content/posts/how-plant-care-reminders-work.md")));
  assert.deepEqual(await target.lookup("k2"), { status: "absent" });
});

test("a publishing folder that is not a repository is an error, not an empty one", async () => {
  const { target, repoDir } = rig();
  execFileSync("rm", ["-rf", join(repoDir, ".git")]);
  assert.deepEqual(await target.lookup("k3"), { status: "unknown" });
});

// The whole pipeline into the real starter site, including a site that lives under
// a path. Skipped if the starter site is not installed (./setup.sh --minimal).
for (const url of ["https://sproutlog.example", "https://someone.example/project"]) {
  test(`draft, approve, build and verify with the starter site at ${url}`, { skip: !starterSiteInstalled(), timeout: 60_000 }, async () => {
    const config = testConfig((c) => { c.site.url = url; c.site.ctaUrls = [`${url}/signup/`]; });
    config.release = rehearsalRelease(tempDir()).release;
    const rig = await makeApp({ config });
    const c = await toAwaitingApproval(rig);
    rig.app.approvals.record(sign(rig.app, c.id));
    await rig.worker.drain();
    const release = rig.app.db.get("SELECT status, checks FROM releases WHERE job_id = ?", c.id)!;
    assert.equal(release.status, "verified", String(release.checks));
    const html = readFileSync(join(config.release.website!.repoDir, c.targetUrls[0]!, "index.html"), "utf8");
    assert.ok(html.includes(c.currentRevision!) && html.includes(`href="${url}${c.targetUrls[0]}"`));
  });
}
