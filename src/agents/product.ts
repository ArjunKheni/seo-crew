import { readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { arr, obj, parse, str } from "../core/schema.ts";

const productSchema = obj({
  note: str({}),
  sources: arr(obj({ id: str({ min: 1 }), title: str({}), origin: str({}), retrievedAt: str({}), file: str({ min: 1 }) }), { min: 1 }),
  claims: arr(obj({ id: str({ min: 1 }), statement: str({ min: 5 }), sourceId: str({ min: 1 }), excerpt: str({ min: 5 }) }), { min: 1 }),
  assets: arr(obj({ id: str({ min: 1 }), path: str({ min: 1 }), description: str({}), permission: str({ min: 5 }) })),
  consents: arr(obj({ id: str({ min: 1 }), quote: str({ min: 5 }), record: str({ min: 5 }) })),
});
export interface ProductEvidence {
  note: string;
  sources: { id: string; title: string; origin: string; retrievedAt: string; text: string }[];
  claims: { id: string; statement: string; sourceId: string; excerpt: string }[];
  assets: { id: string; path: string; description: string; permission: string }[];
  consents: { id: string; quote: string; record: string }[];
}
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Reloaded from disk on every call, so QA reads the sources itself. */
export function loadProduct(file: string): ProductEvidence {
  const raw = parse(productSchema, JSON.parse(readFileSync(file, "utf8")), "product evidence");
  const root = dirname(resolve(file));
  return {
    ...raw,
    sources: raw.sources.map(({ file: f, ...s }) => {
      const full = resolve(root, f);
      if (!full.startsWith(root + sep)) throw new Error(`source ${s.id} points outside the evidence folder`);
      return { ...s, text: readFileSync(full, "utf8") };
    }),
  };
}
/** Claim ids whose excerpt really appears in the cited source. */
export function verifiedClaims(p: ProductEvidence): Map<string, { statement: string; excerpt: string; sourceId: string }> {
  return new Map(p.claims.filter((c) => {
    const src = p.sources.find((s) => s.id === c.sourceId);
    return src && squash(src.text).includes(squash(c.excerpt));
  }).map((c) => [c.id, c]));
}
