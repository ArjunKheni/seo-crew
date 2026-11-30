import { site } from "./art.mjs";

export const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ld = (x) => JSON.stringify(x).replace(/</g, "\\u003c");

/** `base` is the path part of the site address, e.g. "/repo" for a GitHub project page. */
export function layout({ SITE, base, url, title, description, image, type = "website", jsonld = [], body, revision, noindex = false }) {
  const canonical = SITE + url;
  const link = (href) => (href.startsWith("/") ? base + href : href);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'none'; base-uri 'self'; form-action 'none'; object-src 'none'">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${noindex ? "noindex" : "index, follow, max-image-preview:large"}">
<link rel="canonical" href="${esc(canonical)}">${revision ? `\n<meta name="seo-crew-revision" content="${esc(revision)}">` : ""}
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">${image ? `\n<meta property="og:image" content="${esc(SITE + image)}">\n<meta name="twitter:card" content="summary_large_image">` : ""}
<link rel="alternate" type="application/rss+xml" title="${esc(site.name)}" href="${base}/feed.xml">
<link rel="stylesheet" href="${base}/assets/styles.css">
${jsonld.map((x) => `<script type="application/ld+json">${ld(x)}</script>`).join("\n")}
</head>
<body>
<header class="nav"><a class="logo" href="${base}/">${esc(site.name)}</a>
<nav><a href="${base}${site.postsPath}">${esc(site.postsTitle)}</a> <a class="button" href="${esc(link(site.cta.href))}" data-track="${esc(site.cta.trackingId)}">${esc(site.cta.label)}</a></nav></header>
<main>
${body}
</main>
<footer><p>${esc(site.tagline)}</p><p>${site.footer.map(([n, h]) => `<a href="${esc(link(h))}">${esc(n)}</a>`).join(" ")}</p></footer>
</body>
</html>
`;
}
