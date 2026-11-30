// Finds photos for a post: new, large ones from Pexels (free licence; needs
// your own PEXELS_API_KEY), then your own pictures in the site's art-library
// folder. A photo already on another post is passed over. Too few good photos is an
// error, not a shortcut. Used only when release.website.images is "photos".
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { errorText, Rejected } from "../core/util.ts";

export interface Photo { id: string; alt: string; credit: string | null; creditUrl: string | null }
export type Shape = "portrait" | "landscape";
export interface PhotoOptions { sourceDir: string; query: string; shape: Shape; count: number; used: Set<string>; apiKey: string | undefined; fetch?: typeof fetch }

/** Long and short edge a downloaded original must reach to stay sharp. */
const MIN_LONG = 2400, MIN_SHORT = 1600;
const STOP = new Set("a an and are as at be can do for from how in is it of on or that the to what when with your you without guide ideas step".split(" "));
export const searchTerms = (title: string, context = ""): string => [...(title.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)).slice(0, 3), context].join(" ").trim();

interface Found { id: number; url: string; photographer: string; alt?: string; width: number; height: number; src: { original: string } }

async function fromPexels(o: PhotoOptions): Promise<Photo[]> {
  if (!o.apiKey || o.count <= 0) return [];
  const get = o.fetch ?? fetch;
  const res = await get(`https://api.pexels.com/v1/search?per_page=40&orientation=${o.shape}&query=${encodeURIComponent(o.query)}`, { headers: { authorization: o.apiKey }, redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`photo search failed: HTTP ${res.status}`);
  const dir = join(o.sourceDir, "art-library");
  const out: Photo[] = [], seen = new Set<string>(); // one photo per photographer: shots from one shoot look alike
  for (const p of ((await res.json()) as { photos?: Found[] }).photos ?? []) {
    if (out.length >= o.count) break;
    const name = `pexels-${Number(p.id)}`;
    if (!Number.isInteger(p.id) || o.used.has(`lib/${name}`) || seen.has(p.photographer)) continue;
    if (Math.max(p.width, p.height) < MIN_LONG || Math.min(p.width, p.height) < MIN_SHORT) continue;
    if (!p.src?.original?.startsWith("https://images.pexels.com/") || !p.url?.startsWith("https://www.pexels.com/")) continue;
    const size = o.shape === "portrait" ? "h=2000" : "w=2000";
    const img = await get(`${p.src.original.split("?")[0]}?auto=compress&cs=tinysrgb&${size}`, { redirect: "error", signal: AbortSignal.timeout(30_000) });
    if (!img.ok || !/^image\/jpe?g/.test(img.headers.get("content-type") ?? "")) continue;
    const bytes = Buffer.from(await img.arrayBuffer());
    if (bytes.length > 8_000_000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) continue;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.jpg`), bytes);
    const photo = { id: `lib/${name}`, alt: String(p.alt ?? "").slice(0, 120), credit: String(p.photographer).slice(0, 80), creditUrl: p.url };
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(photo, null, 2));
    out.push(photo);
    seen.add(p.photographer);
  }
  return out;
}

/** Your own pictures, and earlier downloads that no post ended up using. */
function fromFolder(o: PhotoOptions): Photo[] {
  const dir = join(o.sourceDir, "art-library");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^[a-z0-9_-]+\.jpg$/.test(f)).sort().map((f) => {
    const meta = join(dir, f.replace(/\.jpg$/, ".json"));
    const known = existsSync(meta) ? (JSON.parse(readFileSync(meta, "utf8")) as Partial<Photo>) : {};
    return { id: `lib/${f.slice(0, -4)}`, alt: known.alt ?? "", credit: known.credit ?? null, creditUrl: known.creditUrl ?? null };
  }).filter((p) => !o.used.has(p.id));
}

export async function choosePhotos(o: PhotoOptions): Promise<Photo[]> {
  let why = o.apiKey ? "" : "PEXELS_API_KEY is not set";
  const photos = await fromPexels(o).catch((e) => { why = errorText(e); return [] as Photo[]; });
  for (const p of fromFolder(o)) if (photos.length < o.count && !photos.some((x) => x.id === p.id)) photos.push(p);
  if (photos.length < o.count) throw new Rejected("no_photos", `needs ${o.count} unused photos, found ${photos.length}${why ? ` (${why})` : ""}`);
  return photos;
}
