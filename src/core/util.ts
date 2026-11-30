import { createHash, randomUUID } from "node:crypto";

export const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** Stable JSON: object keys sorted, so equal content always hashes the same. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
}

export const hashOf = (v: unknown): string => sha256(canonicalJson(v));
export const newId = (prefix: string): string => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

export interface Clock { now(): number }
export const systemClock: Clock = { now: () => Date.now() };
/** A clock tests and the demo move by hand. */
export class ManualClock implements Clock {
  t: number;
  constructor(start: string | number) { this.t = typeof start === "string" ? Date.parse(start) : start; }
  now(): number { return this.t; }
  advance(ms: number): void { this.t += ms; }
}
export const iso = (ms: number): string => new Date(ms).toISOString();
export const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bAIza[0-9A-Za-z_-]{20,}/g,
  /\bya29\.[0-9A-Za-z_-]{10,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /(?<=[?&](?:key|token|access_token|api_key|secret)=)[^&\s"']+/gi,
  /(?<=\/\/)[^/\s:@"']+:[^/\s@"']+(?=@)/g,
];
const SECRET_KEY = /^(.*(api[_-]?key|secret|password|passwd|private[_-]?key|authorization|access[_-]?token|refresh[_-]?token|cookie|webhook[_-]?url).*|token)$/i;

export function redactText(s: string): string {
  return SECRET_PATTERNS.reduce((out, re) => out.replace(re, "[REDACTED]"), s);
}
export function redact(v: unknown): unknown {
  if (typeof v === "string") return redactText(v);
  if (Array.isArray(v)) return v.map(redact);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) && typeof x === "string" ? "[REDACTED]" : redact(x)]));
  }
  return v;
}

export const errorText = (e: unknown): string => redactText(e instanceof Error ? e.message : String(e));

export async function withTimeout<T>(ms: number, label: string, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ac.abort(); reject(new TimeoutError(`${label} timed out after ${ms} ms`)); }, ms);
  });
  try { return await Promise.race([run(ac.signal), timeout]); }
  finally { clearTimeout(timer); }
}
export class TimeoutError extends Error {}
/** A request the system refuses on principle: authority, policy or state. */
export class Rejected extends Error {
  code: string;
  constructor(code: string, message: string) { super(`${code}: ${message}`); this.code = code; }
}
