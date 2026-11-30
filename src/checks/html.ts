// Small regex-based HTML reader for the checks. It reads static markup only:
// it does not run JavaScript (rendered-DOM comparison is a manual skill).
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const attrs = (tag: string): Record<string, string> =>
  Object.fromEntries([...tag.matchAll(/([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map((m) => [m[1]!.toLowerCase(), decode(m[3] ?? m[4] ?? m[5] ?? "")]));

export interface PageFacts {
  title: string; metaDescription: string; canonicals: string[]; robots: string; h1s: string[];
  links: { href: string; rel: string; anchor: string; track: string }[];
  images: { src: string; alt: string | null }[]; revision: string | null; text: string; jsonLdErrors: number;
}
export function readPage(html: string): PageFacts {
  const clean = html.replace(/<!--[\s\S]*?-->/g, "");
  const body = clean.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ");
  const strip = (s: string) => decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const metas = [...body.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const meta = (n: string) => metas.filter((a) => a.name?.toLowerCase() === n).map((a) => a.content ?? "").join(", ");
  let jsonLdErrors = 0;
  for (const m of clean.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { JSON.parse(m[1]!); } catch { jsonLdErrors++; }
  }
  return {
    title: strip(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""),
    metaDescription: meta("description"),
    robots: meta("robots").toLowerCase(),
    canonicals: [...body.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0])).filter((a) => a.rel?.toLowerCase() === "canonical").map((a) => a.href ?? ""),
    h1s: [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => strip(m[1]!)),
    links: [...body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => { const a = attrs(m[1]!); return { href: a.href ?? "", rel: a.rel ?? "", anchor: strip(m[2]!), track: a["data-track"] ?? "" }; }),
    images: [...body.matchAll(/<img\b[^>]*>/gi)].map((m) => { const a = attrs(m[0]); return { src: a.src ?? "", alt: a.alt ?? null }; }),
    revision: metas.find((a) => a.name === "seo-crew-revision")?.content ?? null,
    text: strip(body.replace(/<head\b[\s\S]*?<\/head>/i, " ")),
    jsonLdErrors,
  };
}
export const sitemapLocs = (xml: string): { loc: string; lastmod: string | null }[] =>
  [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({
    loc: decode(m[1]!.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1] ?? ""),
    lastmod: m[1]!.match(/<lastmod>\s*([^<]*?)\s*<\/lastmod>/)?.[1] ?? null,
  }));
/** W3C Datetime, the only lastmod format the sitemap protocol allows. */
export const validLastmod = (s: string) => /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/.test(s);
