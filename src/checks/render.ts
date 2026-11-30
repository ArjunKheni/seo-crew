import type { Candidate } from "../core/types.ts";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ld = (x: unknown) => JSON.stringify(x).replace(/</g, "\\u003c");

/** Renders a candidate to a standalone page. All text is escaped. */
export function renderPage(c: Candidate, revisionHash: string): string {
  const blocks = c.blocks.map((b) => `<section data-kind="${b.kind}"${b.style ? ` style="${esc(b.style)}"` : ""}>${b.heading ? `\n<h2>${esc(b.heading)}</h2>` : ""}\n<p>${esc(b.text)}</p>\n</section>`).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(c.title)}</title>
<meta name="description" content="${esc(c.metaDescription)}">
<meta name="robots" content="${esc(c.robots)}">
<meta name="seo-crew-revision" content="${revisionHash}">
<link rel="canonical" href="${esc(c.canonical)}">
${c.jsonLd.map((x) => `<script type="application/ld+json">${ld(x)}</script>`).join("\n")}
<style>body{font:17px/1.6 system-ui,sans-serif;margin:0 auto;max-width:42rem;padding:16px}img{max-width:100%;height:auto}</style>
</head>
<body>
<main>
<h1>${esc(c.h1)}</h1>
${blocks}
${c.assets.map((a) => `<img src="${esc(a.path)}" alt="${esc(a.alt)}">`).join("\n")}
<ul>
${c.links.map((l) => `<li><a href="${esc(l.href)}"${l.rel ? ` rel="${esc(l.rel)}"` : ""}>${esc(l.anchor)}</a></li>`).join("\n")}
</ul>
<p><a href="${esc(c.cta.href)}" data-track="${c.cta.trackingId}">${esc(c.cta.label)}</a></p>
</main>
</body>
</html>
`;
}
