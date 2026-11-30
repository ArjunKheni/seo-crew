-- History cannot be rewritten through the application's connection.
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
CREATE TRIGGER artifacts_no_update BEFORE UPDATE ON artifacts BEGIN SELECT RAISE(ABORT, 'artifacts are immutable'); END;
CREATE TRIGGER artifacts_no_delete BEFORE DELETE ON artifacts BEGIN SELECT RAISE(ABORT, 'artifacts are immutable'); END;
CREATE TRIGGER qa_no_rewrite BEFORE UPDATE OF job_id, revision_hash, reviewer_id, verdict, checks ON qa_records BEGIN SELECT RAISE(ABORT, 'qa records are immutable'); END;
CREATE TRIGGER qa_no_delete BEFORE DELETE ON qa_records BEGIN SELECT RAISE(ABORT, 'qa records are immutable'); END;
CREATE TRIGGER approvals_no_rewrite BEFORE UPDATE OF job_id, revision_hash, approver_id, decision, payload, signature, simulated, expires_at ON approvals BEGIN SELECT RAISE(ABORT, 'approvals are immutable'); END;
CREATE TRIGGER approvals_no_delete BEFORE DELETE ON approvals BEGIN SELECT RAISE(ABORT, 'approvals are immutable'); END;
