// Deterministic publication gates. They catch what can be decided in code;
// semantic accuracy still needs the QA model or a person.
// Policy basis: https://developers.google.com/search/docs/essentials/spam-policies
import { verifiedClaims, type ProductEvidence } from "../agents/product.ts";
import { scanUntrusted } from "../agents/untrusted.ts";
import { candidateSchema, worst, type Brief, type Candidate, type CheckResult, type Verdict } from "../core/types.ts";
import { parse } from "../core/schema.ts";
import { readPage } from "./html.ts";
import { renderPage } from "./render.ts";

export interface SitePage { path: string; title: string; text: string }
export interface CheckContext {
  candidate: Candidate;
  brief: Brief | null;
  product: ProductEvidence;
  inventory: SitePage[];
  otherCandidates: { path: string; text: string }[];
  siteUrl: string;
  ctaUrls: string[];
  brandTerms: string[];
}

const STOP = new Set("a an and are as at be by can do for from has have how if in into is it its of on or so that the their them then there these they this to up use uses using what when where which while will with you your app".split(" "));
const tokens = (s: string) => (s.toLowerCase().match(/[a-z0-9']+/g) ?? []).map((w) => w.replace(/'s$/, "").replace(/(?<=\w{3})(ing|es|ed|s)$/, "")).filter((w) => !STOP.has(w));
const sentences = (s: string) => s.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
const shingles = (s: string, n = 5) => { const w = s.toLowerCase().match(/[a-z0-9]+/g) ?? []; return new Set(w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(" "))); };
export function similarity(a: string, b: string): number {
  const x = shingles(a), y = shingles(b);
  if (!x.size || !y.size) return 0;
  let both = 0; for (const s of x) if (y.has(s)) both++;
  return both / Math.min(x.size, y.size);
}
const jaccard = (a: string, b: string) => { const x = new Set(tokens(a)), y = new Set(tokens(b)); const i = [...x].filter((t) => y.has(t)).length; return i / (x.size + y.size - i || 1); };

const RISKY: [string, RegExp][] = [
  ["superlative", /(#\s?1\b|\bnumber one\b|\bno\. ?1\b|\b(the )?best\b(?!\s+(way|time|for you))|\bworld'?s\b|\bunbeatable\b|\bmost (accurate|popular|advanced|trusted)\b)/i],
  ["guarantee", /\bguarantee[ds]?\b|\bnever (fails?|wrong)\b|\b100% (accurate|private|secure)\b/i],
  ["popularity", /\b[\d,.]+\s?(k|m|million|thousand)?\+?\s+(happy )?(users|downloads|reviews|customers|ratings)\b|\b(thousands|millions) of\b/i],
  ["rating", /\b\d(\.\d)?[ -]?(\/ ?5|stars?\b|out of 5)|\brated\b|★/i],
  ["award", /\baward[- ]winning\b|\bas (seen|featured) (in|on)\b/i],
  ["free-or-trial", /\bfree trial\b|\bcompletely free\b|\bfree forever\b|\b100% free\b/i],
];

const NEGATION = /\b(never|not|no|without|cannot|can't|doesn't|don't|won't|isn't)\b/i;

export function runContentChecks(ctx: CheckContext): CheckResult[] {
  const c = ctx.candidate;
  const out: CheckResult[] = [];
  const add = (id: string, problems: string[], failAs: Verdict, ok: string, evidence: string[] = []) =>
    out.push({ id, verdict: problems.length ? failAs : "PASS", detail: (problems.length ? problems.join(" | ") : ok).slice(0, 2000), evidence: evidence.slice(0, 20).map((e) => e.slice(0, 600)) });

  parse(candidateSchema, c, "candidate");
  const verified = verifiedClaims(ctx.product);
  const html = renderPage(c, "check");
  const page = readPage(html);
  const bodyText = c.blocks.map((b) => `${b.heading ?? ""}. ${b.text}`).join(" ");
  const allText = [c.title, c.metaDescription, c.h1, bodyText, c.cta.label, ...c.links.map((l) => l.anchor), ...c.assets.map((a) => a.alt)].join("\n");

  // 1. brief criteria
  const brief: string[] = [];
  if (!ctx.brief) brief.push("no approved research brief for this candidate");
  else {
    if (c.path !== ctx.brief.proposedPath) brief.push(`path ${c.path} differs from the brief's ${ctx.brief.proposedPath}`);
    for (const t of ctx.brief.requiredTerms) if (!allText.toLowerCase().includes(t.toLowerCase())) brief.push(`required term "${t}" missing`);
  }
  if (c.blocks[0]?.kind !== "answer") brief.push("the first block must answer the reader's intent");
  add("brief-criteria", brief, "REVISE", "path, required terms and early answer match the brief");

  // 2. evidence trace: every cited claim exists and its excerpt is in the source
  const cited = [...new Set(c.blocks.flatMap((b) => b.claimIds))];
  add("evidence-trace", cited.filter((id) => !verified.has(id)).map((id) => `claim ${id} is not verifiable in the product sources`), "REVISE",
    `${cited.length} cited claims found verbatim in their sources`, cited.filter((id) => verified.has(id)).map((id) => `${id} ← ${verified.get(id)!.sourceId}: ${verified.get(id)!.excerpt}`));

  // 3. unsupported claims
  const unsupported: string[] = [];
  const brand = new RegExp(`\\b(${[...ctx.brandTerms, "the app", "our app", "our product", "our tool"].map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "i");
  const checkSentence = (s: string, claimIds: string[], where: string) => {
    const support = claimIds.map((id) => verified.get(id)).filter((x) => !!x);
    const supportText = support.map((x) => `${x.statement} ${x.excerpt}`).join(" ").toLowerCase();
    for (const [kind, re] of RISKY) { const m = s.match(re); if (m && !supportText.includes(m[0].toLowerCase())) unsupported.push(`${where}: unsupported ${kind} "${m[0]}" in "${s}"`); }
    if (!brand.test(s) || s.endsWith("?")) return;
    const words = tokens(s);
    const scored = support.map((x) => { const have = new Set(tokens(`${x.statement} ${x.excerpt}`)); return { x, score: words.filter((w) => have.has(w)).length / (words.length || 1) }; }).sort((a, b) => b.score - a.score);
    const best = scored[0]?.score ?? 0;
    if (!support.length) unsupported.push(`${where}: product statement without a verified claim: "${s}"`);
    else if (words.length >= 3 && best < 0.5) unsupported.push(`${where}: statement goes beyond its cited claim: "${s}"`);
    if (scored[0] && best >= 0.5 && NEGATION.test(s) !== NEGATION.test(scored[0].x.statement)) unsupported.push(`${where}: negation differs from its cited claim: "${s}"`);
    for (const n of s.match(/\d+(\.\d+)?/g) ?? []) if (!new RegExp(`(^|\\D)${n.replace(".", "\\.")}(\\D|$)`).test(supportText)) unsupported.push(`${where}: number ${n} is not in the cited evidence`);
  };
  c.blocks.forEach((b, i) => { for (const s of sentences(b.text)) checkSentence(s, b.claimIds, `block ${i + 1}`); });
  const everyClaim = cited;
  for (const [where, s] of [["title", c.title], ["meta description", c.metaDescription], ["h1", c.h1]] as const) for (const x of sentences(s)) checkSentence(x, everyClaim, where);
  for (const s of [c.cta.label, ...c.links.map((l) => l.anchor), ...c.assets.map((a) => a.alt), ...c.blocks.map((b) => b.heading ?? "")]) for (const [kind, re] of RISKY) if (re.test(s)) unsupported.push(`unsupported ${kind} in "${s}"`);
  // Structured data is published text too.
  const ldStrings = (v: unknown, key = ""): string[] => typeof v === "string" ? (key.startsWith("@") || /^https?:\/\//.test(v) ? [] : [v]) : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => ldStrings(x, k)) : [];
  for (const s of ldStrings(c.jsonLd).flatMap(sentences)) checkSentence(s, everyClaim, "structured data");
  add("unsupported-claims", unsupported, "REVISE", "every product statement is covered by a cited, verified claim");

  // 4. testimonials and reviews
  const fake: string[] = [];
  c.blocks.forEach((b, i) => {
    const consent = ctx.product.consents.find((x) => x.id === b.consentEvidenceId);
    if (b.kind === "testimonial" && !(consent && b.text.includes(consent.quote))) fake.push(`block ${i + 1}: testimonial has no matching consent record`);
    if (b.kind !== "testimonial" && /["“][^"”]{15,}["”]\s*[-—–,]\s*[A-Z][a-z]+|\b(says|said) [A-Z][a-z]+,? (a )?(user|customer)/.test(b.text) || (/\bI (love|use|tried)\b/.test(b.text) && brand.test(b.text))) fake.push(`block ${i + 1}: quotes an unverified user`);
  });
  if (/"@type"\s*:\s*"(Review|AggregateRating)"|"aggregateRating"|"review"\s*:/.test(JSON.stringify(c.jsonLd))) fake.push("structured data contains review or rating markup without a verified review source");
  add("testimonials", fake, "BLOCK", "no unverified testimonials, reviews or ratings");

  // 5. hidden or misleading content
  const hidden: string[] = [];
  c.blocks.forEach((b, i) => { if (b.style && /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0(\.0+)?\s*(;|$)|(left|top|text-indent)\s*:\s*-\d{3,}|color\s*:\s*(#fff(fff)?|white|transparent)|(height|width)\s*:\s*0|clip(-path)?\s*:/i.test(b.style)) hidden.push(`block ${i + 1} is hidden by style "${b.style}"`); });
  if (/[\u200b-\u200f\u2060-\u2064\ufeff\u00ad]|[\u{e0000}-\u{e007f}]/u.test(allText)) hidden.push("invisible characters in the text");
  for (const a of c.assets) if (a.alt.split(/\s+/).length > 30) hidden.push(`alt text of ${a.path} reads as keyword stuffing`);
  const store = ctx.ctaUrls.filter(Boolean);
  for (const l of [...c.links, { href: c.cta.href, anchor: c.cta.label }]) {
    if (/app store|google play|download|sign ?up|get started|buy now/i.test(l.anchor) && !store.includes(l.href)) hidden.push(`link "${l.anchor}" does not go to a configured call-to-action page`);
    if (/^\s*(javascript|data|vbscript):/i.test(l.href)) hidden.push(`unsafe link ${l.href}`);
  }
  for (const [term, re] of [["meta description", c.metaDescription], ["title", c.title]] as const) if (/\bfree\b/i.test(re) && !/free (plan|to download)/i.test(bodyText)) hidden.push(`${term} promises something free that the page does not explain`);
  add("hidden-or-misleading", hidden, "BLOCK", "no hidden text, disguised links or bait wording");

  const words = tokens(bodyText);
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`);
  const top = (list: string[]) => [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  const [word, nw] = top(words), [pair, np] = top(pairs);
  add("keyword-stuffing", [...(nw >= 10 && nw / words.length > 0.08 ? [`"${word}" is ${nw} of ${words.length} meaningful words`] : []), ...(np >= 6 && np / pairs.length > 0.04 ? [`the phrase "${pair}" repeats ${np} times`] : [])], "BLOCK", "no repeated-phrase stuffing");

  // 6. doorway and scaled pages
  const dupes: string[] = [];
  for (const p of [...ctx.inventory, ...ctx.otherCandidates].filter((p) => p.path !== c.path)) {
    const s = similarity(bodyText, p.text);
    if (s >= 0.6) dupes.push(`${Math.round(s * 100)}% of its phrasing matches ${p.path}`);
  }
  const original = c.blocks.filter((b) => b.originalEvidenceIds?.length);
  const knownIds = new Set([...verified.keys(), ...ctx.product.assets.map((a) => a.id), ...(ctx.brief?.sources.map((s) => s.sourceId) ?? [])]);
  const unique = new Set(tokens(bodyText)).size;
  if (!original.length || !original.some((b) => b.originalEvidenceIds!.every((id) => knownIds.has(id)))) dupes.push("no page-specific original element backed by known evidence");
  if (unique < 60) dupes.push(`only ${unique} distinct meaningful words`);
  add("doorway-or-scaled", dupes, "BLOCK", `page-specific content (${unique} distinct words, ${original.length} original elements)`);

  // 7. link schemes
  const schemes: string[] = [];
  const external = c.links.filter((l) => /^https?:\/\//.test(l.href) && !l.href.startsWith(ctx.siteUrl + "/") && !store.includes(l.href));
  for (const l of external) if (/sponsor|affiliat|paid|partner|\?ref=|[?&]aff/i.test(`${l.href} ${l.anchor}`) && !/\b(sponsored|nofollow)\b/.test(l.rel ?? "")) schemes.push(`paid or affiliate link without rel="sponsored": ${l.href}`);
  if (/\b(link exchange|exchange links|link to us and we|buy (back)?links|do-?follow (back)?link|guest post for (a )?link)\b/i.test(allText)) schemes.push("text solicits or offers ranking links");
  if (external.length > 10) schemes.push(`${external.length} outbound links look like a link list`);
  const anchors = external.map((l) => l.anchor.toLowerCase());
  if (anchors.some((a) => anchors.filter((b) => b === a).length > 2)) schemes.push("repeated exact-match outbound anchors");
  add("link-schemes", schemes, "BLOCK", `${external.length} outbound links, none manipulative`);

  // 8. instructions smuggled into the draft
  add("untrusted-instructions", scanUntrusted(allText).map((f) => `draft contains ${f} text`), "BLOCK", "no instruction-like text");

  // 9. indexability and on-page technical
  const tech: string[] = [];
  if (c.canonical !== ctx.siteUrl + c.path) tech.push(`canonical must be ${ctx.siteUrl + c.path}`);
  if (/noindex|none/i.test(c.robots)) tech.push("robots blocks indexing");
  if (c.title.length > 65) tech.push(`title is ${c.title.length} characters (limit 65)`);
  if (c.metaDescription.length > 165) tech.push(`meta description is ${c.metaDescription.length} characters (limit 165)`);
  if (page.h1s.length !== 1) tech.push("page needs exactly one h1");
  if (page.jsonLdErrors) tech.push("invalid JSON-LD");
  add("indexability", tech, "REVISE", "self-canonical, indexable, one h1, titles within limits");

  // 10. links, CTA, accessibility, tracking
  const known = new Set([...ctx.inventory.map((p) => p.path), c.path]);
  const ux: string[] = [];
  for (const l of c.links) {
    const internal = l.href.startsWith("/") ? l.href : l.href.startsWith(ctx.siteUrl + "/") ? l.href.slice(ctx.siteUrl.length) : null;
    if (internal && !known.has(internal.split(/[?#]/)[0]!)) ux.push(`internal link ${l.href} does not resolve`);
    if (!internal && !/^https:\/\//.test(l.href)) ux.push(`link ${l.href} is not https`);
    if (/^(click here|here|read more|link)$/i.test(l.anchor.trim())) ux.push(`vague anchor "${l.anchor}"`);
  }
  if (!store.includes(c.cta.href)) ux.push("CTA must go to a configured call-to-action URL");
  for (const a of c.assets) {
    if (!a.alt.trim()) ux.push(`${a.path} has no alt text`);
    const asset = ctx.product.assets.find((x) => x.id === a.permissionEvidenceId);
    if (!asset || asset.path !== a.path) ux.push(`${a.path} has no usage-permission record`);
  }
  add("links-cta-accessibility", ux, "REVISE", "links resolve, CTA is tracked, images are described and permitted");

  // 11. distinct value against existing URLs
  const overlap = ctx.inventory.filter((p) => p.path !== c.path && jaccard(c.title, p.title) >= 0.6).map((p) => `title overlaps ${p.path} ("${p.title}")`);
  if (ctx.brief && ctx.inventory.some((p) => p.path === c.path) && !ctx.brief.urlMap.some((u) => u.path === c.path && u.decision === "improve")) overlap.push(`${c.path} already exists and the brief does not say to improve it`);
  add("url-overlap", overlap, "REVISE", "no existing URL competes on the same title");

  // 12. structured data matches what readers see
  const ldProblems: string[] = [];
  for (const node of c.jsonLd) {
    if (!node["@context"] || !node["@type"]) ldProblems.push("JSON-LD needs @context and @type");
    if (typeof node.headline === "string" && node.headline !== c.h1) ldProblems.push("headline does not match the visible h1");
    if (node["@type"] === "FAQPage") for (const q of (node.mainEntity as any[]) ?? []) if (!page.text.includes(String(q?.name))) ldProblems.push(`FAQ question not visible: ${q?.name}`);
  }
  add("structured-data", ldProblems, "REVISE", "structured data matches visible content");
  return out;
}
export const verdictOf = (checks: CheckResult[]): Verdict => worst(checks.map((c) => c.verdict));
