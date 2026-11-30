// Connects your own project: writes a local config (ignored by git), an evidence
// folder for facts about your product, and a topic list. Live model calls,
// publishing, autopilot and dashboards all stay off.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { PROJECT_ROOT, validateConfig } from "../core/config.ts";

export interface InitAnswers { url?: string; name?: string; description?: string; cta?: string; id?: string }

export async function init(given: InitAnswers, root = PROJECT_ROOT, log: (s: string) => void = console.log): Promise<void> {
  const file = join(root, "config/config.local.json");
  if (existsSync(file)) throw new Error(`${file} already exists; edit it, or delete it and run init again`);
  const rl = process.stdin.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  const ask = async (key: keyof InitAnswers, question: string, fallback = ""): Promise<string> => {
    const value = given[key] ?? ((await rl?.question(`${question}${fallback ? ` [${fallback}]` : ""}: `)) || fallback);
    if (!value.trim()) throw new Error(`--${key} is required`);
    return value.trim();
  };
  try {
    const url = (await ask("url", "Your website address (https://…)")).replace(/\/+$/, "");
    const name = await ask("name", "Product or site name");
    const description = await ask("description", "One sentence: what it is and who it is for");
    const cta = await ask("cta", "Where should a call to action point", `${url}/`);
    const id = await ask("id", "Short id (letters, numbers, dashes)", name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "my-site");
    const config = JSON.parse(readFileSync(join(PROJECT_ROOT, "config/config.example.json"), "utf8"));
    Object.assign(config.site, { id, name, description, url, ctaUrls: [cta], brandTerms: [name.toLowerCase()] });
    config.productEvidenceFile = "config/evidence/evidence.json";
    config.autopilot.topicsFile = "config/topics.local.txt";
    validateConfig(config);

    const evidence = join(root, "config/evidence");
    mkdirSync(join(evidence, "sources"), { recursive: true });
    const keep = (path: string, text: string) => { if (!existsSync(path)) writeFileSync(path, text); };
    keep(join(evidence, "sources/product-page.txt"), "Paste true text about your product here, for example your pricing and feature pages.\n");
    keep(join(evidence, "evidence.json"), JSON.stringify({
      note: "Facts the agents may state. A claim counts only when its excerpt appears word for word in its source file.",
      sources: [{ id: "src-product-page", title: "Product page", origin: url, retrievedAt: new Date().toISOString().slice(0, 10), file: "sources/product-page.txt" }],
      claims: [{ id: "c-example", statement: "Replace with one true statement about your product", sourceId: "src-product-page", excerpt: "replace with words copied from the source file" }],
      assets: [], consents: [],
    }, null, 2) + "\n");
    keep(join(root, "config/topics.local.txt"), "# One topic per line, used by autopilot in order.\n");
    writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
    log(`Wrote config/config.local.json for ${name}.

Next:
  1. npm run doctor                          see what is ready and what is missing
  2. npm run audit                           check your live site (read-only, no key)
  3. Fill config/evidence/                   the facts the writers may use
  4. docs/connect-your-project.md            model key, Search Console, publishing, dashboard`);
  } finally { rl?.close(); }
}
