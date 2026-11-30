// A small, dependency-free schema builder. Each schema validates at runtime,
// types the value, and exports JSON Schema for model structured output.
export interface Schema<T> {
  json: Record<string, unknown>;
  check(v: unknown, path: string, errors: string[]): void;
  optional?: boolean;
  readonly _type?: T;
}
export type Infer<S> = S extends Schema<infer T> ? T : never;

const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

export function str(o: { min?: number; max?: number; pattern?: RegExp } = {}): Schema<string> {
  const { min = 0, max = 20_000, pattern } = o;
  return {
    json: { type: "string", ...(min ? { minLength: min } : {}), maxLength: max, ...(pattern ? { pattern: pattern.source } : {}) },
    check(v, p, e) {
      if (typeof v !== "string") return void e.push(`${p}: expected string, got ${kind(v)}`);
      if (v.length < min || v.length > max) e.push(`${p}: length ${v.length} outside ${min}..${max}`);
      if (pattern && !pattern.test(v)) e.push(`${p}: does not match ${pattern}`);
    },
  };
}
export function num(o: { min?: number; max?: number; int?: boolean } = {}): Schema<number> {
  return {
    json: { type: o.int ? "integer" : "number", ...(o.min !== undefined ? { minimum: o.min } : {}), ...(o.max !== undefined ? { maximum: o.max } : {}) },
    check(v, p, e) {
      if (typeof v !== "number" || !Number.isFinite(v)) return void e.push(`${p}: expected number, got ${kind(v)}`);
      if (o.int && !Number.isInteger(v)) e.push(`${p}: expected integer`);
      if ((o.min !== undefined && v < o.min) || (o.max !== undefined && v > o.max)) e.push(`${p}: ${v} out of range`);
    },
  };
}
export const bool: Schema<boolean> = {
  json: { type: "boolean" },
  check(v, p, e) { if (typeof v !== "boolean") e.push(`${p}: expected boolean, got ${kind(v)}`); },
};
export function oneOf<const T extends readonly string[]>(values: T): Schema<T[number]> {
  return {
    json: { type: "string", enum: [...values] },
    check(v, p, e) { if (typeof v !== "string" || !values.includes(v)) e.push(`${p}: expected one of ${values.join("|")}`); },
  };
}
export function arr<T>(item: Schema<T>, o: { min?: number; max?: number } = {}): Schema<T[]> {
  const { min = 0, max = 500 } = o;
  return {
    json: { type: "array", items: item.json, ...(min ? { minItems: min } : {}), maxItems: max },
    check(v, p, e) {
      if (!Array.isArray(v)) return void e.push(`${p}: expected array, got ${kind(v)}`);
      if (v.length < min || v.length > max) e.push(`${p}: ${v.length} items outside ${min}..${max}`);
      v.forEach((x, i) => item.check(x, `${p}[${i}]`, e));
    },
  };
}
export function opt<T>(s: Schema<T>): Schema<T | undefined> & { optional: true } {
  return { json: s.json, optional: true, check: (v, p, e) => { if (v !== undefined) s.check(v, p, e); } };
}
/** Free-form JSON object (only for opaque inputs, never for model decisions). */
export const anyObject: Schema<Record<string, unknown>> = {
  json: { type: "object" },
  check(v, p, e) { if (kind(v) !== "object") e.push(`${p}: expected object, got ${kind(v)}`); },
};
type Props = Record<string, Schema<unknown>>;
type OptionalKeys<P extends Props> = { [K in keyof P]: P[K] extends { optional: true } ? K : never }[keyof P];
type ObjectOf<P extends Props> =
  { [K in Exclude<keyof P, OptionalKeys<P>>]: Infer<P[K]> } & { [K in OptionalKeys<P>]?: Infer<P[K]> };
/** Strict object: unknown keys are rejected, so output cannot smuggle extra fields. */
export function obj<P extends Props>(props: P): Schema<{ [K in keyof ObjectOf<P>]: ObjectOf<P>[K] }> {
  return {
    json: { type: "object", additionalProperties: false, properties: Object.fromEntries(Object.entries(props).map(([k, s]) => [k, s.json])), required: Object.keys(props).filter((k) => !props[k]!.optional) },
    check(v, p, e) {
      if (kind(v) !== "object") return void e.push(`${p}: expected object, got ${kind(v)}`);
      const o = v as Record<string, unknown>;
      for (const k of Object.keys(o)) if (!Object.hasOwn(props, k)) e.push(`${p}.${k}: unknown field`);
      for (const [k, s] of Object.entries(props)) {
        if (!Object.hasOwn(o, k)) { if (!s.optional) e.push(`${p}.${k}: required`); }
        else s.check(o[k], `${p}.${k}`, e);
      }
    },
  };
}
export class SchemaError extends Error {
  errors: string[];
  constructor(name: string, errors: string[]) { super(`${name} failed validation: ${errors.slice(0, 8).join("; ")}`); this.errors = errors; }
}
export function parse<T>(schema: Schema<T>, value: unknown, name: string): T {
  const errors: string[] = [];
  schema.check(value, name, errors);
  if (errors.length) throw new SchemaError(name, errors);
  return value as T;
}
