// Banners for posts: a headline set in an openly licensed font on flat colour,
// either on its own ("type") or beside photos from art-library/. Text is drawn as
// vector paths, so it looks the same on macOS, Linux and Windows.
//   node src/art.mjs --preview '<json>'   checks the plan and prints a small webp as base64
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const site = JSON.parse(fs.readFileSync(path.join(here, "../site.json"), "utf8"));
const LIBRARY = path.join(here, "../art-library");
export const STYLES = ["editorial", "cover", "gallery", "type"];
const SIZES = { wide: [1600, 900], social: [1200, 630], pin: [1000, 1500] };
/** Shortest edge a photo needs, so nothing is blown up. */
const MIN_EDGE = 1200;

// Fonts: Fraunces and Inter (SIL Open Font License). Set site.json "fonts" to use
// your own .ttf or .otf, for example for a script these do not cover.
export const FONT_FILES = {
  headline: site.fonts?.headline ? path.resolve(here, "..", site.fonts.headline) : require.resolve("@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf"),
  body: site.fonts?.body ? path.resolve(here, "..", site.fonts.body) : require.resolve("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
  bodyBold: site.fonts?.bodyBold ? path.resolve(here, "..", site.fonts.bodyBold) : require.resolve("@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf"),
};
const loaded = new Map();
const font = (key) => {
  if (!loaded.has(key)) { const b = fs.readFileSync(FONT_FILES[key]); loaded.set(key, opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))); }
  return loaded.get(key);
};
const OPTIONS = { kerning: true, features: { liga: false, rlig: false } };
const measure = (key, s, size, spacing = 0) => font(key).getAdvanceWidth(s, size, OPTIONS) + spacing * Math.max(0, [...s].length - 1);
/** One line of text as an SVG path, optionally letter-spaced. */
function line(key, s, x, y, size, fill, spacing = 0) {
  const f = font(key);
  if (!spacing) return `<path fill="${fill}" d="${f.getPath(s, x, y, size, OPTIONS).toPathData(2)}"/>`;
  let at = x;
  return [...s].map((ch) => { const d = f.getPath(ch, at, y, size, OPTIONS).toPathData(2); at += f.getAdvanceWidth(ch, size, OPTIONS) + spacing; return `<path fill="${fill}" d="${d}"/>`; }).join("");
}
function wrap(key, s, size, width) {
  const lines = [];
  for (const word of s.split(/\s+/)) {
    const next = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && measure(key, next, size) <= width) lines[lines.length - 1] = next; else lines.push(word);
  }
  return lines;
}
const MAX_LINES = 4;
/** The largest headline that fits the box in at most four lines, with even line lengths. */
export function fit(s, width, height, max, key = "headline") {
  for (let size = max; size >= 14; size -= 2) {
    let lines = wrap(key, s, size, width);
    if (lines.length > MAX_LINES || lines.length * size * 1.14 > height || lines.some((l) => measure(key, l, size) > width)) continue;
    for (let narrow = width * 0.96; narrow >= width * 0.6; narrow -= width * 0.04) {
      const next = wrap(key, s, size, narrow);
      if (next.length > lines.length || next.some((l) => measure(key, l, size) > narrow)) break;
      lines = next;
    }
    return { size, lines };
  }
  throw new Error("the headline does not fit the banner");
}

/** Kicker, headline, rule and name inside a box. */
function words(plan, [x, y, w, h], unit, centre = false) {
  const [, ink, accent] = site.themes[plan.theme];
  const left = (width) => (centre ? x + (w - width) / 2 : x);
  const kicker = plan.kicker.toUpperCase(), small = unit * 0.85, spacing = small * 0.16, brandSize = unit * 1.35, gap = unit * 1.1;
  const room = h - small - brandSize - gap * 3.5;
  const title = fit(plan.headline, w, room, Math.round(unit * 4.2));
  const block = title.lines.length * title.size * 1.14;
  const top = y + small + gap + Math.max(0, (room - block) / 2);
  return [
    line("bodyBold", kicker, left(measure("bodyBold", kicker, small, spacing)), y + small, small, accent, spacing),
    ...title.lines.map((l, i) => line("headline", l, left(measure("headline", l, title.size)), top + title.size * (0.95 + i * 1.14), title.size, ink)),
    `<rect x="${left(unit * 3)}" y="${y + h - brandSize - gap}" width="${unit * 3}" height="${Math.max(3, unit * 0.14)}" fill="${accent}"/>`,
    line("headline", plan.brand, left(measure("headline", plan.brand, brandSize)), y + h - brandSize * 0.2, brandSize, ink),
  ].join("");
}

/** Flat shapes used instead of a photo. They carry no words, so cropping cuts nothing. */
function shapes(plan, [x, y, w, h]) {
  const [bg, ink, accent] = site.themes[plan.theme];
  const seed = [...plan.headline].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const u = Math.min(w, h) / 4, flip = seed % 2;
  const leaf = (cx, cy, r, fill, turn) => `<path transform="rotate(${turn} ${cx} ${cy})" fill="${fill}" d="M${cx - r} ${cy}Q${cx - r} ${cy - r} ${cx} ${cy - r}L${cx + r} ${cy - r}Q${cx + r} ${cy + r} ${cx} ${cy + r}L${cx - r} ${cy + r}Z"/>`;
  const turn = (seed % 4) * 90;
  return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${accent}"/>
<circle cx="${x + w * (flip ? 0.72 : 0.28)}" cy="${y + h * 0.3}" r="${u * 1.15}" fill="${bg}"/>
${leaf(x + w * (flip ? 0.34 : 0.66), y + h * 0.66, u * 1.05, ink, turn)}
<circle cx="${x + w * (flip ? 0.8 : 0.22)}" cy="${y + h * 0.82}" r="${u * 0.42}" fill="${bg}"/></svg>`;
}

const photoFile = (id) => path.join(LIBRARY, `${String(id).slice(4)}.jpg`);
const exists = (id) => /^lib\/[a-z0-9_-]+$/.test(id) && fs.existsSync(photoFile(id));

export function checkPlan(plan) {
  const photos = Array.isArray(plan?.photos) ? plan.photos : [];
  const inline = Array.isArray(plan?.inline) ? plan.inline : [];
  const style = STYLES.includes(plan?.style) ? plan.style : "type";
  if (style !== "type" && (photos.length !== 3 || photos.some((p) => !exists(p)))) throw new Error("this layout needs three photos that exist in art-library/");
  if (inline.some((i) => !exists(i.photo))) throw new Error("an article picture is missing from art-library/");
  if (!Object.hasOwn(site.themes, plan?.theme)) throw new Error("unknown art theme");
  if (typeof plan.headline !== "string" || !plan.headline.trim() || plan.headline.length > 150) throw new Error("art needs a headline of up to 150 characters");
  return { photos, inline, style, theme: plan.theme, headline: plan.headline.trim(), kicker: String(plan.kicker || site.postsTitle).slice(0, 40), brand: String(plan.brand || site.name).slice(0, 40) };
}

async function checkSharpEnough(ids) {
  for (const id of ids) {
    const { width, height } = await sharp(photoFile(id)).metadata();
    if (Math.min(width, height) < MIN_EDGE) throw new Error(`${id} is ${width}x${height}; photos need at least ${MIN_EDGE}px on the shorter side`);
  }
}
/** A photo filling a box, lightly sharpened. When height must be cut it keeps the
 * top, where heads usually are; when width must be cut it frames the busiest part. */
export async function crop(id, width, height) {
  const m = await sharp(photoFile(id)).metadata();
  const turned = (m.orientation ?? 1) > 4; // stored on its side
  const shape = turned ? m.height / m.width : m.width / m.height;
  const position = shape < width / height ? "top" : sharp.strategy.attention;
  return sharp(photoFile(id)).rotate().resize(width, height, { fit: "cover", position }).sharpen({ sigma: 0.6 }).toBuffer();
}
const place = async (id, [left, top, width, height]) => ({ input: await crop(id, width, height), left, top });
const svg = (W, H, inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`);

// Each style says where the pictures go and where the words go, for all three shapes.
async function compose(plan, shape) {
  const [W, H] = SIZES[shape];
  const [bg] = site.themes[plan.theme];
  const [a, b, c] = plan.photos;
  const pin = shape === "pin";
  const u = pin ? 28 : W / 52;
  const m = Math.round(W * 0.05), g = Math.round(W * 0.008);
  let drawn = `<rect width="${W}" height="${H}" fill="${bg}"/>`, photos = [];
  if (plan.style === "type") {
    const art = pin ? [0, 940, W, H - 940] : [Math.round(W * 0.62), 0, W - Math.round(W * 0.62), H];
    drawn += shapes(plan, art) + words(plan, pin ? [m + 20, m + 20, W - 2 * m - 40, 940 - 2 * m - 40] : [m, m, art[0] - 2 * m, H - 2 * m], u);
  } else if (plan.style === "cover") {
    const panel = pin ? [0, 1000, W, H - 1000] : [0, 0, Math.round(W * 0.42), H];
    photos = [await place(a, pin ? [0, 0, W, 1000] : [panel[2], 0, W - panel[2], H])];
    drawn += words(plan, [m, panel[1] + m, panel[2] - 2 * m, panel[3] - 2 * m], pin ? 24 : u);
  } else if (plan.style === "gallery") {
    const top = pin ? 560 : Math.round(H * 0.5);
    const height = H - top - m, full = W - 2 * m, gap = g * 2;
    const third = Math.floor((full - 2 * gap) / 3), half = Math.floor((full - gap) / 2), tall = Math.round(height * 0.62);
    const boxes = pin
      ? [[m, top, full, tall], [m, top + tall + gap, half, height - tall - gap], [m + half + gap, top + tall + gap, half, height - tall - gap]]
      : [0, 1, 2].map((i) => [m + i * (third + gap), top, third, height]);
    photos = await Promise.all([a, b, c].map((id, i) => place(id, boxes[i])));
    drawn += words(plan, [m * 2, Math.round(m * 0.7), W - 4 * m, top - Math.round(m * 1.3)], pin ? 26 : u * 0.8, true);
  } else {
    const column = pin ? 0 : Math.round(W * 0.42);
    const width = W - column, height = pin ? 960 : H;
    const big = Math.round(width * 0.62), side = width - big - g, half = Math.floor((height - g) / 2);
    photos = [await place(a, [column, 0, big, height]), await place(b, [column + big + g, 0, side, half]), await place(c, [column + big + g, half + g, side, height - half - g])];
    drawn += words(plan, pin ? [m + 20, 1010, W - 2 * m - 40, H - 1010 - m] : [m, m, column - 2 * m, H - 2 * m], pin ? 24 : u);
  }
  return sharp(svg(W, H, drawn)).composite(photos).png().toBuffer();
}

/** Returns a PNG buffer of one shape: wide, social or pin. */
export async function render(raw, shape = "wide") {
  const plan = checkPlan(raw);
  await checkSharpEnough(plan.photos);
  return compose(plan, shape);
}

/** Writes every picture a post needs into `dir`. */
export async function writeArt(raw, slug, dir) {
  const plan = checkPlan(raw);
  await checkSharpEnough([...plan.photos, ...plan.inline.map((i) => i.photo)]);
  const [wide, social, pin] = await Promise.all(["wide", "social", "pin"].map((s) => compose(plan, s)));
  const webp = (input, file) => input.webp({ quality: 86, smartSubsample: true }).toFile(path.join(dir, file));
  const jpeg = (png, file) => sharp(png).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: "4:4:4" }).toFile(path.join(dir, file));
  const thumb = (w) => (plan.photos[0] ? crop(plan.photos[0], w, Math.round(w * 0.75)) : sharp(svg(800, 600, shapes(plan, [0, 0, 800, 600]))).resize(w).png().toBuffer());
  await Promise.all([
    webp(sharp(wide), `art-${slug}-1600.webp`), webp(sharp(wide).resize(800), `art-${slug}-800.webp`),
    jpeg(social, `art-${slug}-social.jpg`), jpeg(pin, `art-${slug}-pin.jpg`),
    ...[400, 800].map(async (w) => webp(sharp(await thumb(w)), `art-${slug}-card-${w}.webp`)),
    ...plan.inline.flatMap((item, i) => [720, 1440].map(async (w) => webp(sharp(await crop(item.photo, w, Math.round((w * 2) / 3))), `art-${slug}-in${i + 1}-${w}.webp`))),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "--preview") {
  const raw = JSON.parse(process.argv[3]);
  await checkSharpEnough(checkPlan(raw).inline.map((i) => i.photo));
  const png = await render(raw);
  process.stdout.write((await sharp(png).resize(480).webp({ quality: 72 }).toBuffer()).toString("base64"));
}
