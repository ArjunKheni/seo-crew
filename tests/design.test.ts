// The designer: large fresh photos, no repeats, safe downloads.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { pictureSections } from "../src/design/design.ts";
import { choosePhotos, searchTerms } from "../src/design/photos.ts";
import { resolvePath } from "../src/core/config.ts";
import type { Candidate } from "../src/core/types.ts";
import { starterSiteInstalled } from "../src/setup/rehearsal.ts";
import { rejects, tempDir } from "./helpers.ts";

const photo = (id: number, host = "images.pexels.com", width = 3000) => ({ id, url: `https://www.pexels.com/photo/${id}/`, photographer: `P${id}`, alt: "a fern", width, height: 3600, src: { original: `https://${host}/${id}.jpg` } });
const fake = (list: unknown[], calls: string[] = []) => (async (url: string) => {
  calls.push(url);
  return url.startsWith("https://api.pexels.com/") ? Response.json({ photos: list }) : new Response(new Uint8Array([0xff, 0xd8, 0xff, 1]), { headers: { "content-type": "image/jpeg" } });
}) as typeof fetch;
const base = (dir: string) => ({ sourceDir: dir, query: "fern", shape: "portrait" as const, count: 3, used: new Set<string>() });

test("large new Pexels photos are saved with credit; used, small and foreign ones are skipped", async () => {
  const dir = tempDir(), calls: string[] = [];
  const r = await choosePhotos({ ...base(dir), used: new Set(["lib/pexels-1"]), apiKey: "test-key", fetch: fake([photo(1), photo(2, "evil.example"), photo(6, "images.pexels.com", 900), photo(3), photo(4), photo(5)], calls) });
  assert.deepEqual(r.map((p) => p.id), ["lib/pexels-3", "lib/pexels-4", "lib/pexels-5"]);
  assert.equal(r[0]!.credit, "P3");
  assert.ok(existsSync(join(dir, "art-library", "pexels-3.json")));
  assert.ok(!calls.some((u) => u.includes("evil.example") || u.includes("/6.jpg")));
});

test("only one photo per photographer is taken from a search", async () => {
  const same = (id: number) => ({ ...photo(id), photographer: "Same" });
  const r = await choosePhotos({ ...base(tempDir()), count: 2, apiKey: "k", fetch: fake([same(1), same(2), photo(3)]) });
  assert.deepEqual(r.map((p) => p.id), ["lib/pexels-1", "lib/pexels-3"]);
});

test("headlines take at most four lines, and a tall photo cut to a wide box keeps its top", { skip: !starterSiteInstalled() }, async () => {
  const name: string = resolvePath("starter-site/src/art.mjs");
  const art = await import(name);
  for (const headline of ["How plant care reminders work", "A much longer headline about choosing pots, soil and light for every plant in a small and rather shady flat"]) {
    for (const [w, h] of [[800, 700], [420, 640]]) assert.ok(art.fit(headline, w, h, 130).lines.length <= 4, headline);
  }
  const dir = resolvePath("starter-site/art-library"), file = join(dir, "test-tall.jpg");
  const made = !existsSync(dir);
  mkdirSync(dir, { recursive: true });
  const sharp = createRequire(resolvePath("starter-site/package.json"))("sharp");
  try {
    const red = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#ff0000" } }).png().toBuffer();
    await sharp({ create: { width: 300, height: 900, channels: 3, background: "#0000ff" } }).composite([{ input: red, left: 0, top: 0 }]).jpeg().toFile(file);
    const { data } = await sharp(await art.crop("lib/test-tall", 300, 200)).raw().toBuffer({ resolveWithObject: true });
    assert.ok(data[0] > 200 && data[2] < 60, "the red top is kept");
  } finally { rmSync(made ? dir : file, { recursive: true, force: true }); }
});

test("your folder works without a key, but too few photos is an error and nothing else is substituted", async () => {
  const dir = tempDir();
  mkdirSync(join(dir, "art-library"));
  writeFileSync(join(dir, "art-library", "mine.jpg"), "x");
  assert.deepEqual((await choosePhotos({ ...base(dir), count: 1, apiKey: undefined })).map((p) => p.id), ["lib/mine"]);
  await assert.rejects(choosePhotos({ ...base(dir), apiKey: undefined }), rejects("no_photos"));
  await assert.rejects(choosePhotos({ ...base(tempDir()), apiKey: "k", fetch: (async () => new Response("", { status: 401 })) as typeof fetch }), /HTTP 401/);
});

test("search words come from the title and pictures from the sections", () => {
  assert.equal(searchTerms("How to repot a monstera", "houseplant"), "repot monstera houseplant");
  const c = { h1: "T", blocks: ["A", "B", "C", "D"].map((heading) => ({ kind: "section", heading, text: "x", claimIds: [] })) } as unknown as Candidate;
  assert.deepEqual(pictureSections(c), ["A", "C"]);
});
