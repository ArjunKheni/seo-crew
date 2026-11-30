import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT_ROOT } from "../core/config.ts";
import type { Role } from "../core/types.ts";

export const STATUSES = ["automated", "model_assisted", "manual_evidence", "future_connector"] as const;
export interface Skill {
  id: string; name: string; owner: Role; collaborators: Role[];
  inputs: string[]; output: string; verification: string; status: (typeof STATUSES)[number];
}
let cache: Skill[] | undefined;
export function loadCatalog(): Skill[] {
  return (cache ??= (JSON.parse(readFileSync(join(PROJECT_ROOT, "skills/catalog.json"), "utf8")) as { skills: Skill[] }).skills);
}
/** Only the capabilities a job names are loaded into its prompt. */
export function skillsFor(ids: string[]): Skill[] {
  return ids.map((id) => {
    const s = loadCatalog().find((x) => x.id === id);
    if (!s) throw new Error(`unknown capability ${id}`);
    return s;
  });
}
