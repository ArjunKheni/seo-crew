import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { PROJECT_ROOT } from "../core/config.ts";
import { redact, sha256, type Clock } from "../core/util.ts";

export type Row = Record<string, any>;

export class Db {
  raw: DatabaseSync;
  clock: Clock;
  private depth = 0;
  constructor(file: string, clock: Clock) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.raw = new DatabaseSync(file);
    this.clock = clock;
    this.raw.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
    this.migrate();
  }
  all(sql: string, ...p: SQLInputValue[]): Row[] { return this.raw.prepare(sql).all(...p) as Row[]; }
  get(sql: string, ...p: SQLInputValue[]): Row | undefined { return this.raw.prepare(sql).get(...p) as Row | undefined; }
  run(sql: string, ...p: SQLInputValue[]): number { return Number(this.raw.prepare(sql).run(...p).changes); }

  /** Write transaction. BEGIN IMMEDIATE serialises writers across processes. Synchronous only. */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.raw.exec("BEGIN IMMEDIATE");
    this.depth++;
    try {
      const out = fn();
      if (out instanceof Promise) throw new Error("transactions must be synchronous");
      this.raw.exec("COMMIT");
      return out;
    } catch (e) {
      this.raw.exec("ROLLBACK");
      throw e;
    } finally { this.depth--; }
  }

  private migrate(): void {
    this.raw.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at INTEGER NOT NULL)");
    const dir = join(PROJECT_ROOT, "migrations");
    for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(dir, name), "utf8");
      this.tx(() => {
        const done = this.get("SELECT checksum FROM schema_migrations WHERE name = ?", name);
        if (done) {
          if (done.checksum !== sha256(sql)) throw new Error(`migration ${name} changed after it was applied; add a new migration instead`);
          return;
        }
        this.raw.exec(sql);
        this.run("INSERT INTO schema_migrations VALUES (?, ?, ?)", name, sha256(sql), this.clock.now());
      });
    }
  }

  audit(actor: string, action: string, subject: string, detail: unknown = {}): void {
    this.run("INSERT INTO audit (at, actor, action, subject, detail) VALUES (?, ?, ?, ?, ?)", this.clock.now(), actor, action, subject, JSON.stringify(redact(detail)));
  }
  setting(key: string): string | undefined { return this.get("SELECT value FROM settings WHERE key = ?", key)?.value; }
  setSetting(key: string, value: string): void { this.run("INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value); }
  get paused(): boolean { return this.setting("paused") === "1"; }
  close(): void { this.raw.close(); }
}
