// Publishes an approved page into a static website: writes a Markdown post into the
// site source, cross-links related older posts, runs the site's build command,
// copies the output into a clone of the publishing repository (for example a GitHub
// Pages repository) and commits it. It pushes only when `push` is on; otherwise
// nothing leaves this computer (a dry run).
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type { Candidate } from "../core/types.ts";
import type { Art } from "../design/design.ts";
import type { Deployment, LivePage, Lookup, ReleaseTarget } from "./targets.ts";

const exec = promisify(execFile);
export interface WebsiteOptions {
  sourceDir: string; repoDir: string; siteUrl: string; push: boolean; liveWaitMs: number;
  contentPrefix: string; category: string; contentDir: string; outputDir: string; buildCommand: string[];
  images: "typographic" | "photos" | "off";
  /** The designer's plan for a revision, if one was made. */
  art?: (revisionHash: string) => Art | null;
  /** Tests replace the site build. */
  build?: (o: WebsiteOptions, signal: AbortSignal) => Promise<void>;
}

/** Model text is shown as text: no HTML and no Markdown syntax gets through. */
export const plain = (s: string): string =>
  s.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/([\\`*_[\]|~])/g, "\\$1").replace(/^([#+=-])/, "\\$1").replace(/^(\d+)([.)])/, "$1\\$2");

export function slugOf(path: string, prefix: string): string {
  const slug = path.startsWith(prefix) && path.endsWith("/") ? path.slice(prefix.length, -1) : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error(`the website publishes only ${prefix}<slug>/ pages, not ${path}`);
  return slug;
}

const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !["with", "your", "what", "that", "this", "from", "guide", "when"].includes(w)));
/** Older posts closest in subject, judged by words shared in slug, title and keywords. */
export function relatedPosts(postsDir: string, slug: string, subject: string, limit = 3): string[] {
  const mine = words(`${slug} ${subject}`);
  return readdirSync(postsDir).filter((f) => f.endsWith(".md") && f !== `${slug}.md`).map((f) => {
    const head = readFileSync(join(postsDir, f), "utf8").split(/^---$/m)[1] ?? "";
    const theirs = words(`${f} ${head.split("\n").filter((l) => /^(title|keywords|category):/.test(l)).join(" ")}`);
    return { slug: f.slice(0, -3), score: [...mine].filter((w) => theirs.has(w)).length };
  }).sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug)).slice(0, limit).map((p) => p.slug);
}

/** Puts `slug` first in a post's `related` list. The post's dates are left alone. */
export function addRelated(markdown: string, slug: string): string {
  const m = /^related:\s*\[(.*)\]\s*$/m.exec(markdown);
  if (!m) return markdown.replace(/^---\n/, `---\nrelated: [${slug}]\n`);
  const list = m[1]!.split(",").map((s) => s.trim()).filter(Boolean);
  if (list.includes(slug)) return markdown;
  return markdown.replace(m[0], `related: [${[slug, ...list].join(", ")}]`);
}

export function toPost(c: Candidate, revisionHash: string, date: string, related: string[], art: Art | null, category: string): string {
  const q = JSON.stringify;
  const faq = c.blocks.filter((b) => b.kind === "faq" && b.heading).map((b) => `  - ${q([b.heading, b.text])}`);
  const front = [`title: ${q(c.h1)}`, `seoTitle: ${q(c.title)}`, `description: ${q(c.metaDescription)}`, `date: ${date}`, `category: ${q(category)}`,
    `related: [${related.join(", ")}]`, `revision: ${q(revisionHash)}`, `cta: ${q(c.cta)}`, ...(art ? [`art: ${q(art)}`] : []), ...(faq.length ? ["faq:", ...faq] : [])];
  const body = c.blocks.map((b) => `${b.heading ? `## ${plain(b.heading)}\n\n` : ""}${plain(b.text)}`);
  const links = c.links.filter((l) => /^(\/(?!\/)|https:\/\/)[^\s()<>"]*$/.test(l.href)).map((l) => `- [${plain(l.anchor)}](${l.href})`);
  if (links.length) body.push(`## Related reading\n\n${links.join("\n")}`);
  return `---\n${front.join("\n")}\n---\n\n${body.join("\n\n")}\n`;
}

export class WebsiteTarget implements ReleaseTarget {
  name: string;
  acceptsSimulatedApprovals: boolean;
  o: WebsiteOptions;
  constructor(o: WebsiteOptions) { this.o = o; this.name = o.push ? "website" : "website-dryrun"; this.acceptsSimulatedApprovals = !o.push; }

  private async git(args: string[], signal?: AbortSignal): Promise<string> {
    return (await exec("git", ["-C", this.o.repoDir, ...args], { signal, maxBuffer: 10_000_000 })).stdout.trim();
  }
  /** A brand-new publishing repository has no commit yet, and `git log` fails on it. */
  private async hasCommits(): Promise<boolean> {
    await this.git(["rev-parse", "--git-dir"]); // still an error if this is not a repository
    return this.git(["rev-parse", "--verify", "-q", "HEAD"]).then(() => true, () => false);
  }
  private async commitFor(key: string): Promise<string> { return (await this.hasCommits()) ? this.git(["log", "--format=%H", "--fixed-strings", `--grep=SEO-Crew-Release: ${key}`, "-n", "1"]) : ""; }
  private async pushed(commit: string): Promise<boolean> { return (await this.git(["branch", "-r", "--contains", commit])) !== ""; }
  private file(path: string): string {
    const f = resolve(this.o.repoDir, "." + path, path.endsWith("/") ? "index.html" : "");
    if (!f.startsWith(resolve(this.o.repoDir) + sep)) throw new Error(`path ${path} leaves the site`);
    return f;
  }

  async apply(req: Parameters<ReleaseTarget["apply"]>[0], signal: AbortSignal): Promise<Deployment> {
    if (!req.candidate) throw new Error("the website target needs the page content");
    const slug = slugOf(req.candidate.path, this.o.contentPrefix);
    const file = this.file(req.candidate.path);
    const previous = { body: existsSync(file) ? readFileSync(file, "utf8") : null };
    let commit = await this.commitFor(req.idempotencyKey);
    if (!commit) {
      const art = this.o.images === "off" ? null : this.o.art?.(req.revisionHash) ?? null;
      if (this.o.images !== "off" && !art) throw new Error("this draft has no images yet; nothing was published");
      if (await this.git(["status", "--porcelain"], signal)) throw new Error("the website repository has uncommitted changes; nothing was published");
      if (this.o.push && (await this.hasCommits())) await this.git(["pull", "--ff-only"], signal);
      const posts = join(this.o.sourceDir, this.o.contentDir);
      mkdirSync(posts, { recursive: true });
      const own = join(posts, `${slug}.md`);
      if (existsSync(own)) throw new Error(`a post named ${slug} already exists; the website target only adds new posts`);
      const related = relatedPosts(posts, slug, `${req.candidate.h1} ${req.candidate.title}`);
      const before = new Map(related.slice(0, 2).map((s) => [join(posts, `${s}.md`), readFileSync(join(posts, `${s}.md`), "utf8")]));
      try {
        writeFileSync(own, toPost(req.candidate, req.revisionHash, new Date().toISOString().slice(0, 10), related, art, this.o.category));
        for (const [f, text] of before) writeFileSync(f, addRelated(text, slug));
        await (this.o.build ?? buildSite)(this.o, signal);
        cpSync(join(this.o.sourceDir, this.o.outputDir), this.o.repoDir, { recursive: true });
        await this.git(["add", "-A"], signal);
        await this.git(["commit", "-m", `Post: ${req.candidate.h1.replace(/\s+/g, " ").slice(0, 60)}\n\nSEO-Crew-Release: ${req.idempotencyKey}`], signal);
      } catch (e) {
        // Leave both folders as they were, so a failed post cannot ride along with the next one.
        rmSync(own, { force: true });
        for (const [f, text] of before) writeFileSync(f, text);
        if (await this.hasCommits()) await this.git(["reset", "--hard", "-q"]).catch(() => {});
        else await this.git(["rm", "-r", "-q", "-f", "--cached", "--ignore-unmatch", "."]).catch(() => {});
        await this.git(["clean", "-fdq"]).catch(() => {});
        throw e;
      }
      commit = await this.commitFor(req.idempotencyKey);
    }
    if (this.o.push && !(await this.pushed(commit))) await this.git(["push", "-u", "origin", "HEAD"], signal);
    if (this.o.push) await this.waitUntilLive(req.candidate.path, req.revisionHash, signal);
    return { deploymentId: commit, previous };
  }

  /** The host takes a while to serve a push. Verification runs after this either way. */
  private async waitUntilLive(path: string, revisionHash: string, signal: AbortSignal): Promise<void> {
    const end = Date.now() + this.o.liveWaitMs;
    while (Date.now() < end && !signal.aborted) {
      if ((await this.fetchLive(path).catch(() => null))?.body.includes(revisionHash)) return;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  async lookup(key: string): Promise<Lookup> {
    try {
      const commit = await this.commitFor(key);
      // Committed but not pushed counts as absent: applying again pushes that same commit.
      if (!commit || (this.o.push && !(await this.pushed(commit)))) return { status: "absent" };
      return { status: "applied", deploymentId: commit, previous: { body: null } };
    } catch { return { status: "unknown" }; }
  }

  async fetchLive(path: string): Promise<LivePage> {
    if (!this.o.push) {
      const f = this.file(path);
      return existsSync(f) ? { status: 200, headers: {}, body: readFileSync(f, "utf8") } : { status: 404, headers: {}, body: "" };
    }
    const url = new URL(this.o.siteUrl + path); // the site may live under a path, as GitHub project pages do
    if (url.origin !== new URL(this.o.siteUrl).origin) throw new Error(`refusing to fetch ${url.origin}`);
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "cache-control": "no-cache" } });
    return { status: res.status, headers: Object.fromEntries(res.headers), body: (await res.text()).slice(0, 2_000_000) };
  }
}

/** The build gets a minimal environment: no API keys or tokens reach it. */
async function buildSite(o: WebsiteOptions, signal: AbortSignal): Promise<void> {
  const [cmd, ...args] = o.buildCommand as [string, ...string[]];
  await exec(cmd === "node" ? process.execPath : cmd, args, { cwd: o.sourceDir, signal, env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", SITE_URL: o.siteUrl }, maxBuffer: 10_000_000 });
}
