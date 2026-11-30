// The designer: picks the layout, colour and (in "photos" mode) pictures for a
// draft and makes a preview. No model is involved, and the banner's headline is
// the draft's own, so it says nothing the text review has not seen. The default
// "typographic" mode needs no photos, no key and no network.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { App } from "../app.ts";
import { resolvePath } from "../core/config.ts";
import type { Candidate } from "../core/types.ts";
import { Rejected, sha256 } from "../core/util.ts";
import { choosePhotos, searchTerms, type Photo } from "./photos.ts";

export interface InlinePhoto { photo: string; alt: string }
export interface Art {
  headline: string; kicker: string; brand: string; theme: "cream" | "ink" | "clay"; style: "editorial" | "cover" | "gallery" | "type";
  photos: string[]; inline: InlinePhoto[]; alt: string; credits: [name: string, url: string][];
}
export interface Design { art: Art; preview: string | null }
const allPhotos = (a: Art): string[] => [...a.photos, ...(a.inline ?? []).map((i) => i.photo)];

/** Photos already on a published post or planned for another draft. */
export function usedPhotos(app: App, posts: string, exceptJob: string): Set<string> {
  const used = new Set<string>();
  for (const f of existsSync(posts) ? readdirSync(posts).filter((f) => f.endsWith(".md")) : []) {
    const line = /^art: (\{.*\})$/m.exec(readFileSync(join(posts, f), "utf8"));
    if (line) for (const p of allPhotos(JSON.parse(line[1]!) as Art)) used.add(p);
  }
  for (const r of app.db.all("SELECT content FROM artifacts WHERE kind = 'design' AND job_id != ?", exceptJob)) for (const p of allPhotos((JSON.parse(r.content) as Design).art)) used.add(p);
  return used;
}

/** How many article pictures a draft gets, and the section each one illustrates. */
export function pictureSections(c: Candidate): string[] {
  const headings = c.blocks.filter((b) => b.heading && b.kind !== "faq").map((b) => b.heading!);
  if (headings.length < 2) return headings.length ? headings : [c.h1];
  return [headings[0]!, headings[Math.ceil(headings.length / 2)]!].filter(Boolean);
}

export async function designFor(app: App, jobId: string, c: Candidate, signal: AbortSignal, env: NodeJS.ProcessEnv = process.env, get?: typeof fetch): Promise<Design | null> {
  const w = app.config.release.website;
  if (!w || w.images === "off") return null;
  const sourceDir = resolvePath(w.sourceDir);
  const used = usedPhotos(app, join(sourceDir, w.contentDir), jobId);
  const find = async (query: string, shape: "portrait" | "landscape", count: number): Promise<Photo[]> => {
    const found = await choosePhotos({ sourceDir, query: searchTerms(query, w.imageSearchContext), shape, count, used, apiKey: env.PEXELS_API_KEY, fetch: get });
    for (const p of found) used.add(p.id);
    return found;
  };
  const pick = <T>(list: readonly T[], salt: string): T => list[parseInt(sha256(salt + c.path).slice(0, 6), 16) % list.length]!;
  const withPhotos = w.images === "photos";
  const banner = withPhotos ? await find(c.h1, "portrait", 3) : [];
  const inline: { photo: Photo; section: string }[] = [];
  if (withPhotos) for (const section of pictureSections(c)) inline.push({ photo: (await find(`${section} ${c.h1}`, "landscape", 1))[0]!, section });
  const credits = new Map([...banner, ...inline.map((i) => i.photo)].flatMap((p) => (p.credit && p.creditUrl ? [[p.creditUrl, p.credit] as const] : [])));
  const art: Art = {
    headline: c.h1.slice(0, 150), kicker: app.config.site.category, brand: app.config.site.name,
    theme: pick(["cream", "ink", "clay"] as const, "theme"), style: withPhotos ? pick(["editorial", "cover", "gallery"] as const, "style") : "type",
    photos: banner.map((p) => p.id),
    inline: inline.map((i) => ({ photo: i.photo.id, alt: (i.photo.alt || i.section).slice(0, 140) })),
    alt: `${c.h1}: ${banner.map((p) => p.alt).filter(Boolean).join(", ") || `${app.config.site.name} banner`}`.slice(0, 200),
    credits: [...credits].map(([url, name]) => [name, url]),
  };
  const script = join(sourceDir, "src", "art.mjs");
  let preview: string | null = null;
  if (existsSync(script)) {
    // The renderer also refuses photos too small to stay sharp.
    try { preview = (await promisify(execFile)(process.execPath, [script, "--preview", JSON.stringify(art)], { cwd: sourceDir, signal, env: { PATH: env.PATH ?? "", HOME: env.HOME ?? "" }, maxBuffer: 2_000_000 })).stdout; }
    catch (e) { throw new Rejected("bad_art", `the banner could not be made: ${/Error: (.*)/.exec(String((e as { stderr?: string }).stderr))?.[1] ?? "renderer failed"}`); }
  }
  return { art, preview };
}
