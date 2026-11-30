CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  role TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','running','proposed','qa_pending','qa_passed','awaiting_approval','approved','releasing','released','verified','completed','revise','blocked','failed','needs_attention')),
  site TEXT NOT NULL,
  dedup_key TEXT NOT NULL UNIQUE,
  spec TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  revision_count INTEGER NOT NULL DEFAULT 0,
  run_after INTEGER NOT NULL,
  lease_owner TEXT,
  lease_token TEXT,
  lease_expires_at INTEGER,
  current_revision TEXT,
  parent_job_id TEXT REFERENCES jobs(id),
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX jobs_claim ON jobs(state, run_after, created_at);

-- One editor per target URL or template at a time.
CREATE TABLE job_locks (target TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), acquired_at INTEGER NOT NULL);

CREATE TABLE job_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id), from_state TEXT, to_state TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE failures (seq INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id), attempt INTEGER NOT NULL, error TEXT NOT NULL, terminal INTEGER NOT NULL, at INTEGER NOT NULL);

CREATE TABLE evidence (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), source_id TEXT NOT NULL, url TEXT, retrieved_at TEXT NOT NULL, excerpt TEXT NOT NULL, claim TEXT NOT NULL, flags TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);

CREATE TABLE artifacts (seq INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id), kind TEXT NOT NULL, revision_hash TEXT NOT NULL, content TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (job_id, kind, revision_hash));

CREATE TABLE qa_records (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), revision_hash TEXT NOT NULL, reviewer_id TEXT NOT NULL, reviewer_session TEXT NOT NULL, runtime TEXT NOT NULL, verdict TEXT NOT NULL CHECK (verdict IN ('PASS','REVISE','BLOCK')), checks TEXT NOT NULL, summary TEXT NOT NULL, at INTEGER NOT NULL, superseded INTEGER NOT NULL DEFAULT 0);

CREATE TABLE approvals (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), revision_hash TEXT NOT NULL, approver_id TEXT NOT NULL, decision TEXT NOT NULL CHECK (decision IN ('approve','reject')), payload TEXT NOT NULL, signature TEXT NOT NULL, simulated INTEGER NOT NULL, signed_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, nonce TEXT NOT NULL UNIQUE, superseded INTEGER NOT NULL DEFAULT 0);

CREATE TABLE releases (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), revision_hash TEXT NOT NULL, approval_id TEXT NOT NULL REFERENCES approvals(id), idempotency_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL CHECK (status IN ('intent','applied','absent','ambiguous','verified','verify_failed')), target TEXT NOT NULL, deployment_id TEXT, rollback TEXT, checks TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE incidents (id TEXT PRIMARY KEY, dedup_key TEXT NOT NULL, kind TEXT NOT NULL, severity TEXT NOT NULL CHECK (severity IN ('info','warning','critical')), job_id TEXT, detail TEXT NOT NULL, opened_at INTEGER NOT NULL, resolved_at INTEGER);
CREATE UNIQUE INDEX incidents_open ON incidents(dedup_key) WHERE resolved_at IS NULL;

CREATE TABLE observations (seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, target TEXT NOT NULL, ok INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX observations_target ON observations(kind, target, seq);

CREATE TABLE analytics_imports (id TEXT PRIMARY KEY, source TEXT NOT NULL, retrieved_at TEXT NOT NULL, range_start TEXT NOT NULL, range_end TEXT NOT NULL, complete INTEGER NOT NULL, synthetic INTEGER NOT NULL, dataset TEXT NOT NULL, imported_at INTEGER NOT NULL);

CREATE TABLE spend (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), reserved_usd REAL NOT NULL, actual_usd REAL, at INTEGER NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, subject TEXT NOT NULL, detail TEXT NOT NULL);
