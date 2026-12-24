CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  tx_date TEXT NOT NULL,
  tx_time TEXT NOT NULL,
  amount_sen INTEGER NOT NULL CHECK(amount_sen > 0),
  wallet TEXT NOT NULL,
  category TEXT NOT NULL,
  merchant_enc TEXT NOT NULL,
  note_enc TEXT NOT NULL,
  source TEXT NOT NULL,
  dedup_hash TEXT,
  audit_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions (tx_date DESC, tx_time DESC);
CREATE INDEX IF NOT EXISTS idx_tx_wallet ON transactions (wallet);
CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions (category);
CREATE INDEX IF NOT EXISTS idx_tx_dedup ON transactions (dedup_hash);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (key, value) VALUES ('monthly_budget_sen', '250000');
INSERT OR IGNORE INTO settings (key, value) VALUES ('ai_confirm_write', 'true');

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_at ON login_attempts (at);

CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  scope TEXT NOT NULL,
  prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  source TEXT NOT NULL,
  tx_id TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC);
