ALTER TABLE transactions ADD COLUMN tx_type TEXT NOT NULL DEFAULT 'expense' CHECK(tx_type IN ('expense','income','transfer','savings'));
ALTER TABLE transactions ADD COLUMN to_wallet TEXT;
ALTER TABLE transactions ADD COLUMN goal_id TEXT;

CREATE INDEX IF NOT EXISTS idx_tx_type ON transactions (tx_type, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_tx_to_wallet ON transactions (to_wallet);
CREATE INDEX IF NOT EXISTS idx_tx_goal ON transactions (goal_id);

ALTER TABLE wallets ADD COLUMN opening_balance_sen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wallets ADD COLUMN account_group TEXT NOT NULL DEFAULT 'spendable' CHECK(account_group IN ('spendable','savings','wealth'));

CREATE TABLE IF NOT EXISTS savings_goals (
  id TEXT PRIMARY KEY,
  name_enc TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎯',
  color TEXT NOT NULL DEFAULT '#14b8a6',
  kind TEXT NOT NULL DEFAULT 'tabung' CHECK(kind IN ('tabung','emergency','asb','tabung_haji','fd','investment')),
  target_sen INTEGER NOT NULL CHECK(target_sen > 0),
  opening_sen INTEGER NOT NULL DEFAULT 0 CHECK(opening_sen >= 0),
  monthly_plan_sen INTEGER NOT NULL DEFAULT 0 CHECK(monthly_plan_sen >= 0),
  target_date TEXT,
  dividend_rate REAL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO settings (key, value) VALUES ('auto_log_income', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('auto_log_transfers', 'true');
