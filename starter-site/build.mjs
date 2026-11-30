// Builds the site into dist/: static HTML, one stylesheet, banners, sitemap,
// robots.txt and a feed. SITE_URL sets the public address.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import { marked } from "marked";
import { site, writeArt } from "./src/art.mjs";
import { esc, layout } from "./src/layout.mjs";

const SITE = (process.env.SITE_URL || site.defaultUrl).replace(/\/$/, "");
const base = new URL(SITE).pathname.replace(/\/$/, "");
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "dist");
const P = site.postsPath;
fs.rmSync(out, { recursive: true, force: true });
const write = (rel, body) => { const f = path.join(out, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
const readDir = (d) => { const dir = path.join(here, d); return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => ({ slug: f.slice(0, -3), ...matter(fs.readFileSync(path.join(dir, f), "utf8")) })) : []; };
const ymd = (d) => new Date(d).toISOString().slice(0, 10);
/** Site-absolute links in Markdown get the base path of a project page. */
const rebase = (html) => (base ? html.replace(/(href|src)="\/(?!\/)/g, `$1="${base}/`) : html);

const posts = readDir("content/posts").map(({ slug, data, content }) => ({ ...data, slug, html: rebase(marked.parse(content)), words: content.split(/\s+/).length }))
  .sort((a, b) => new Date(b.date) - new Date(a.date) || a.slug.localeCompare(b.slug));
fs.mkdirSync(path.join(out, "img"), { recursive: true });
for (const p of posts) {
  // Posts without an art block get a plain typographic banner.
  p.art ??= { headline: p.title, kicker: p.category, theme: Object.keys(site.themes)[p.slug.length % 3], style: "type", photos: [], inline: [] };
  await writeArt(p.art, p.slug, path.join(out, "img"));
  const spots = [...p.html.matchAll(/<h2[ >]/g)].map((m) => m.index);
  const inline = p.art.inline ?? [];
  const at = inline.map((_, i) => spots[Math.min(spots.length - 1, Math.floor(((i + 0.5) * spots.length) / inline.length))] ?? p.html.length);
  for (let i = inline.length - 1; i >= 0; i--) {
    const src = `${base}/img/art-${p.slug}-in${i + 1}`;
    p.html = `${p.html.slice(0, at[i])}<figure><img src="${src}-720.webp" srcset="${src}-720.webp 720w, ${src}-1440.webp 1440w" sizes="(max-width: 800px) 92vw, 720px" width="1440" height="960" alt="${esc(inline[i].alt)}" loading="lazy"></figure>\n${p.html.slice(at[i])}`;
  }
}

const card = (p) => `<a class="card" href="${base}${P}${p.slug}/"><img src="${base}/img/art-${p.slug}-card-400.webp" srcset="${base}/img/art-${p.slug}-card-400.webp 400w, ${base}/img/art-${p.slug}-card-800.webp 800w" sizes="(max-width: 700px) 92vw, 320px" width="800" height="600" alt="" loading="lazy"><h3>${esc(p.title)}</h3><p>${esc(p.description)}</p></a>`;
const pages = [];
const add = (url, html, lastmod, image) => { write(`${url.slice(1)}index.html`, html); pages.push({ url, lastmod, image }); };

for (const { slug, data, content } of readDir("content/pages")) {
  const url = slug === "home" ? "/" : `/${slug}/`;
  add(url, layout({ SITE, base, url, title: data.seoTitle || data.title, description: data.description,
    body: `<article class="page"><h1>${esc(data.title)}</h1>${rebase(marked.parse(content))}</article>${slug === "home" && posts.length ? `<section><h2>Latest</h2><div class="cards">${posts.slice(0, 3).map(card).join("")}</div></section>` : ""}` }), data.date);
}
add(P, layout({ SITE, base, url: P, title: `${site.postsTitle} | ${site.name}`, description: site.description,
  body: `<h1>${esc(site.postsTitle)}</h1><p class="lede">${esc(site.description)}</p><div class="cards">${posts.map(card).join("")}</div>` }), posts[0]?.date);

for (const p of posts) {
  const url = `${P}${p.slug}/`;
  const related = (p.related || []).map((s) => posts.find((x) => x.slug === s)).filter(Boolean).concat(posts).filter((x, i, a) => x.slug !== p.slug && a.indexOf(x) === i).slice(0, 3);
  const cta = p.cta ? `<p><a class="button" href="${esc(p.cta.href)}" data-track="${esc(p.cta.trackingId)}">${esc(p.cta.label)}</a></p>` : "";
  const credits = (p.art.credits ?? []).filter(([, u]) => u.startsWith("https://www.pexels.com/"));
  add(url, layout({ SITE, base, url, type: "article", revision: p.revision, title: p.seoTitle || `${p.title} | ${site.name}`, description: p.description, image: `/img/art-${p.slug}-social.jpg`,
    jsonld: [
      { "@context": "https://schema.org", "@type": "BlogPosting", headline: p.title, description: p.description, image: [`${SITE}/img/art-${p.slug}-1600.webp`, `${SITE}/img/art-${p.slug}-social.jpg`], datePublished: ymd(p.date), dateModified: ymd(p.updated || p.date), publisher: { "@type": "Organization", name: site.name, url: `${SITE}/` }, mainEntityOfPage: SITE + url, wordCount: p.words },
      ...(p.faq ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: p.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }] : []),
    ],
    body: `<article class="page"><p class="kicker">${esc(p.category)} · updated ${ymd(p.updated || p.date)}</p><h1>${esc(p.title)}</h1><p class="lede">${esc(p.description)}</p>
<img class="banner" src="${base}/img/art-${p.slug}-1600.webp" srcset="${base}/img/art-${p.slug}-800.webp 800w, ${base}/img/art-${p.slug}-1600.webp 1600w" sizes="(max-width: 900px) 92vw, 860px" width="1600" height="900" alt="${esc(p.art.alt || p.title)}">${credits.length ? `<p class="credit">Photos: ${credits.map(([n, u]) => `<a href="${esc(u)}" rel="noopener nofollow">${esc(n)}</a>`).join(", ")} on <a href="https://www.pexels.com/" rel="noopener">Pexels</a></p>` : ""}
${p.html}
${cta}</article>
<section><h2>Keep reading</h2><div class="cards">${related.map(card).join("")}</div></section>` }), p.updated || p.date, `/img/art-${p.slug}-1600.webp`);
}

write("404.html", layout({ SITE, base, url: "/404.html", title: `Not found | ${site.name}`, description: "This page does not exist.", noindex: true, body: "<h1>Page not found</h1>" }));
fs.mkdirSync(path.join(out, "assets"), { recursive: true });
fs.copyFileSync(path.join(here, "src/styles.css"), path.join(out, "assets/styles.css"));
const today = ymd(Date.now());
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${pages.map((p) => `  <url><loc>${SITE}${p.url}</loc><lastmod>${ymd(p.lastmod || today)}</lastmod>${p.image ? `<image:image><image:loc>${SITE}${p.image}</image:loc></image:image>` : ""}</url>`).join("\n")}
</urlset>
`);
write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
write("feed.xml", `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>${esc(site.name)}</title><link>${SITE}${P}</link><description>${esc(site.description)}</description>
${posts.map((p) => `<item><title>${esc(p.title)}</title><link>${SITE}${P}${p.slug}/</link><guid>${SITE}${P}${p.slug}/</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${esc(p.description)}</description></item>`).join("\n")}
</channel></rss>
`);
// GitHub Pages: serve the files as they are.
write(".nojekyll", "");
console.log(`Built ${pages.length} pages (${posts.length} posts) for ${SITE} → dist/`);
