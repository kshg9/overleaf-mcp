-- Hosted overleaf-mcp: users, console sessions, encrypted Overleaf credentials,
-- and D1-backed rate limits.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  github_id TEXT UNIQUE,
  login TEXT NOT NULL,
  email TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Browser sessions for the web console and consent pages. Only the SHA-256 of
-- the cookie token is stored.
CREATE TABLE IF NOT EXISTS console_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_console_sessions_user_id ON console_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_console_sessions_expires_at ON console_sessions(expires_at);

-- One Overleaf connection per user (v1). Cookie and CSRF values are AES-GCM
-- ciphertexts bound to user_id + field via AAD; plaintext never touches D1.
CREATE TABLE IF NOT EXISTS overleaf_connections (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  base_url TEXT NOT NULL,
  overleaf_user_id TEXT NOT NULL,
  email TEXT,
  cookie_ciphertext TEXT NOT NULL,
  csrf_ciphertext TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected',
  needs_reauth_reason TEXT,
  saved_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Fixed-window counters keyed by scope + subject (IP or user id).
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);
