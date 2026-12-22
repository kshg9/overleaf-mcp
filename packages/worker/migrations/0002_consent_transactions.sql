-- Short-lived OAuth consent transactions. Stored in D1 (not KV) so the
-- authorize GET and approval POST are strongly consistent and retries are
-- idempotent.
CREATE TABLE IF NOT EXISTS consent_transactions (
  handle_hash TEXT PRIMARY KEY,
  csrf_hash TEXT NOT NULL,
  request_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  completed_redirect TEXT
);

CREATE INDEX IF NOT EXISTS idx_consent_transactions_expires_at
  ON consent_transactions(expires_at);
