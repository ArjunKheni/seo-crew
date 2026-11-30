// Draws the README graphics. Text becomes vector paths, so GitHub shows the same
// thing to everyone. Run: npm run banners
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import sharp from "sharp";

const require = createRequire(import.meta.url);
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../assets");
const load = (f) => { const b = fs.readFileSync(require.resolve(f)); return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const F = {
  serif: load("@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf"),
  sans: load("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
  bold: load("@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf"),
};
const O = { kerning: true, features: { liga: false, rlig: false } };
const width = (s, f, size) => F[f].getAdvanceWidth(s, size, O);
function text(s, x, y, size, fill, { f = "sans", anchor = "start" } = {}) {
  const left = anchor === "middle" ? x - width(s, f, size) / 2 : anchor === "end" ? x - width(s, f, size) : x;
  return `<path fill="${fill}" d="${F[f].getPath(s, left, y, size, O).toPathData(1)}"/>`;
}
const C = { bg: "#0f1b15", card: "#17271f", line: "#2c4437", ink: "#f2f6ee", muted: "#9fb5a8", green: "#6fe0a6", lime: "#d6f28a", amber: "#f5c46b", blue: "#8db4ff" };
const rect = (x, y, w, h, r, fill, stroke = "none", extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"${extra}/>`;
const doc = (w, h, body, style = "", label = "") => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${style ? `<style>${style}</style>` : ""}${body}</svg>\n`;

const AGENTS = ["Director", "Research", "Content", "Design", "Technical", "QA", "Release", "Analytics", "Outreach"];

function hero(w, h, animated) {
  const flow = AGENTS.slice(0, 7);
  const x0 = 110, gap = (w - 2 * x0) / (flow.length - 1), y = h - 118;
  const nodes = flow.map((n, i) => {
    const x = x0 + i * gap;
    const link = i ? `<line x1="${x - gap + 30}" y1="${y}" x2="${x - 30}" y2="${y}" stroke="${C.line}" stroke-width="3"${animated ? ` stroke-dasharray="8 8" class="march"` : ""}/>` : "";
    const gate = n === "Release" ? text("your approval", x - gap / 2, y - 38, 14, C.amber, { f: "bold", anchor: "middle" }) + `<path d="M${x - gap / 2 - 9} ${y - 9}h18v18h-18z" transform="rotate(45 ${x - gap / 2} ${y})" fill="${C.amber}"/>` : "";
    return `${link}${gate}<circle cx="${x}" cy="${y}" r="24" fill="${C.card}" stroke="${C.green}" stroke-width="2"/><circle cx="${x}" cy="${y}" r="9" fill="${C.green}"${animated ? ` class="dot" style="animation-delay:${i * 0.5}s"` : ' opacity=".9"'}/>${text(n, x, y + 54, 18, C.ink, { f: "bold", anchor: "middle" })}`;
  }).join("");
  const chips = ["Try it with no API key", "QA gate + signed approval", "Private dashboard", "200-skill catalog"];
  let cx = (w - chips.reduce((s, c) => s + width(c, "bold", 17) + 36, 0) - 14 * (chips.length - 1)) / 2;
  const chipRow = chips.map((c) => { const cw = width(c, "bold", 17) + 36; const out = rect(cx, 272, cw, 40, 20, C.card, C.line) + text(c, cx + 18, 298, 17, C.lime, { f: "bold" }); cx += cw + 14; return out; }).join("");
  return doc(w, h, `${rect(0, 0, w, h, animated ? 24 : 0, C.bg)}
<circle cx="${w - 70}" cy="40" r="150" fill="${C.card}"/><circle cx="60" cy="${h * 0.34}" r="70" fill="${C.card}"/>
${text("OPEN-SOURCE AI SEO AGENTS", w / 2, 66, 19, C.green, { f: "bold", anchor: "middle" })}
${text("SEO Crew", w / 2, 172, 108, C.ink, { f: "serif", anchor: "middle" })}
${text("A nine-agent SEO team for your own website", w / 2, 224, 32, C.muted, { anchor: "middle" })}
${text("Analytics and Outreach agents run alongside the publishing line", w / 2, h - 26, 15, C.muted, { anchor: "middle" })}
${chipRow}${nodes}`,
    animated ? `.march{animation:m 1s linear infinite}@keyframes m{to{stroke-dashoffset:-16}}.dot{animation:d 3.5s ease-in-out infinite;transform-box:fill-box;transform-origin:center}@keyframes d{0%,100%{transform:scale(.7);opacity:.45}10%{transform:scale(1.8);opacity:1}25%{transform:scale(1);opacity:.9}}@media (prefers-reduced-motion:reduce){.march,.dot{animation:none}}` : "",
    "SEO Crew: a nine-agent SEO team for your own website");
}

function architecture() {
  const W = 1280, H = 720;
  const box = (x, y, w, h, title, lines, accent = C.green) => rect(x, y, w, h, 14, C.card, C.line) + rect(x, y + 14, 4, h - 28, 2, accent) + text(title, x + 22, y + 34, 19, C.ink, { f: "bold" }) + lines.map((l, i) => text(l, x + 22, y + 60 + i * 22, 15, C.muted)).join("");
  const arrow = (d, color = C.green) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" marker-end="url(#a${color.slice(1)})"/>`;
  const marker = (c) => `<marker id="a${c.slice(1)}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`;
  return doc(W, H, `<defs>${[C.green, C.amber, C.blue].map(marker).join("")}</defs>${rect(0, 0, W, H, 24, C.bg)}
${text("How a page gets from idea to live", 40, 56, 30, C.ink, { f: "serif" })}
${text("INPUTS (yours)", 40, 108, 13, C.muted, { f: "bold" })}
${box(40, 124, 250, 106, "Your website", ["Sitemap, robots, pages", "read-only, allowlisted"])}
${box(40, 250, 250, 106, "Product evidence", ["Text files you provide;", "claims must quote them"])}
${box(40, 376, 250, 106, "Search Console / GA4", ["Optional, read-only", "service account"], C.blue)}
${text("AGENTS ON A DURABLE SQLITE QUEUE", 350, 108, 13, C.muted, { f: "bold" })}
${box(350, 124, 270, 84, "SEO Director", ["Chooses the work"])}
${box(350, 236, 270, 84, "Research & Strategy", ["Brief with sources"])}
${box(350, 348, 270, 84, "Content & On-Page", ["Draft page"])}
${box(350, 460, 270, 84, "Design & Images", ["Banners, no model needed"])}
${box(680, 348, 260, 106, "Technical SEO", ["Deterministic page checks", "plus optional model review"])}
${box(680, 486, 260, 106, "Independent QA", ["PASS / REVISE / BLOCK", "code checks cannot be outvoted"], C.amber)}
${box(990, 486, 250, 106, "Your approval", ["Signed, one revision only", "CLI or dashboard"], C.amber)}
${box(990, 330, 250, 106, "Release Runner", ["No model. Builds, commits,", "pushes only if you allow"])}
${box(990, 174, 250, 106, "Your site repository", ["e.g. GitHub Pages", "then live checks"])}
${arrow("M290 177H342")}${arrow("M290 303H342")}${arrow("M290 429H320V278H342", C.blue)}
${arrow("M485 208V228")}${arrow("M485 320V340")}${arrow("M485 432V452")}
${arrow("M620 390H672")}${arrow("M810 454V478")}${arrow("M940 539H982", C.amber)}${arrow("M1115 486V444", C.amber)}${arrow("M1115 330V288")}
${arrow("M680 565H650V410H628", C.amber)}${text("revise", 642, 590, 13, C.amber, { f: "bold", anchor: "middle" })}
${arrow("M990 205H640V166H628", C.blue)}${text("monitoring: uptime, directives, crawl, rankings", 810, 193, 14, C.blue, { anchor: "middle" })}
${rect(40, 620, 1200, 70, 14, "none", C.line, ' stroke-dasharray="6 6"')}
${text("Everything runs on your computer or server. Dashboards: a local page on 127.0.0.1, or a private repository in your GitHub account.", 640, 662, 17, C.ink, { anchor: "middle" })}`, "", "SEO Crew architecture");
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "banner.svg"), hero(1280, 600, true));
fs.writeFileSync(path.join(OUT, "architecture.svg"), architecture());
await sharp(Buffer.from(hero(1280, 640, false))).png().toFile(path.join(OUT, "social-preview.png"));
const icon = doc(1024, 1024, `${rect(0, 0, 1024, 1024, 220, C.bg)}<path d="M250 700L430 520L560 620L780 330" fill="none" stroke="${C.green}" stroke-width="62" stroke-linecap="round" stroke-linejoin="round"/>${[[250, 700], [430, 520], [560, 620]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="58" fill="${C.ink}"/>`).join("")}<circle cx="780" cy="330" r="84" fill="${C.lime}"/>`);
const iconDir = path.join(OUT, "../plugin/.claude-plugin");
await sharp(Buffer.from(icon)).resize(512).png().toFile(path.join(iconDir, "icon.png"));
console.log("assets/banner.svg, architecture.svg, social-preview.png");
