// A throwaway copy of the starter site and an empty publishing repository, for the
// dry run and the dashboard demo. Nothing is pushed: the repository has no remote.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../core/config.ts";
import { resolvePath } from "../core/config.ts";

export const starterSiteInstalled = (): boolean => existsSync(resolvePath("starter-site/node_modules/sharp"));

export function rehearsalRelease(root: string): { release: Config["release"]; repo: string } {
  const template = resolvePath("starter-site"), site = join(root, "site"), repo = join(root, "published");
  if (!starterSiteInstalled()) throw new Error("the starter site is not installed: run ./setup.sh (or: npm ci --prefix starter-site)");
  rmSync(site, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
  mkdirSync(repo, { recursive: true });
  cpSync(template, site, { recursive: true, filter: (f) => !/[/\\](node_modules|dist)([/\\]|$)/.test(f.slice(template.length)) });
  symlinkSync(join(template, "node_modules"), join(site, "node_modules"), "junction");
  const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "SEO Crew rehearsal"], ["user.email", "rehearsal@example.invalid"], ["commit.gpgsign", "false"]]) git("config", k!, v!);
  return { repo, release: { target: "website", website: { sourceDir: site, repoDir: repo, contentDir: "content/posts", outputDir: "dist", buildCommand: ["node", "build.mjs"], images: "typographic", imageSearchContext: "", push: false, liveWaitSeconds: 0 } } };
}
