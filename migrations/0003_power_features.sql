ALTER TABLE transactions ADD COLUMN reimbursed_sen INTEGER NOT NULL DEFAULT 0 CHECK(reimbursed_sen >= 0);

CREATE TABLE IF NOT EXISTS merchant_rules (
  id TEXT PRIMARY KEY,
  pattern_enc TEXT NOT NULL,
  category TEXT NOT NULL,
  wallet TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS category_budgets (
  category TEXT PRIMARY KEY,
  limit_sen INTEGER NOT NULL CHECK(limit_sen >= 1000),
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recurring_bills (
  id TEXT PRIMARY KEY,
  name_enc TEXT NOT NULL,
  amount_sen INTEGER NOT NULL CHECK(amount_sen > 0),
  wallet TEXT NOT NULL,
  category TEXT NOT NULL,
  due_day INTEGER NOT NULL CHECK(due_day BETWEEN 1 AND 31),
  active INTEGER NOT NULL DEFAULT 1,
  last_paid_month TEXT,
  created_at INTEGER NOT NULL
);
