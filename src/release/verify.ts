import { readPage } from "../checks/html.ts";
import type { Candidate, CheckResult } from "../core/types.ts";
import type { ReleaseTarget } from "./targets.ts";

/** Checks what is actually being served after a release. */
export async function verifyLive(target: ReleaseTarget, c: Candidate, revisionHash: string, siteUrl: string): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  const add = (id: string, ok: boolean, detail: string) => out.push({ id, verdict: ok ? "PASS" : "BLOCK", detail, evidence: [] });
  const live = await target.fetchLive(c.path);
  add("http-status", live.status === 200, `HTTP ${live.status}`);
  const page = readPage(live.body);
  add("live-revision", page.revision === revisionHash, `live revision ${page.revision?.slice(0, 12) ?? "missing"}, expected ${revisionHash.slice(0, 12)}`);
  add("canonical", page.canonicals.length === 1 && page.canonicals[0] === c.canonical, `canonical ${page.canonicals.join(", ") || "missing"}`);
  const header = live.headers["x-robots-tag"] ?? "";
  add("index-directives", !/noindex|none/i.test(`${page.robots} ${header}`), `meta "${page.robots}", header "${header}"`);
  // A site under a path (a GitHub project page) writes that path into its own links.
  const base = new URL(siteUrl).pathname.replace(/\/$/, "");
  const broken: string[] = [];
  for (const l of page.links) {
    const path = base && l.href.startsWith(base + "/") ? l.href.slice(base.length) : l.href.startsWith("/") ? l.href : l.href.startsWith(siteUrl + "/") ? l.href.slice(siteUrl.length) : null;
    if (path && (await target.fetchLive(path.split(/[?#]/)[0]!)).status !== 200) broken.push(l.href);
  }
  add("links", broken.length === 0, broken.length ? `broken: ${broken.join(", ")}` : `${page.links.length} links checked (external links are not fetched)`);
  const cta = page.links.find((l) => l.track === c.cta.trackingId);
  add("conversion-instrumentation", !!cta && cta.href === c.cta.href, cta ? `CTA carries data-track="${cta.track}" (markup only; event delivery is not verified)` : "tracked CTA missing");
  return out;
}
