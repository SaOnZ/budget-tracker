CREATE TABLE IF NOT EXISTS wallets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('bank', 'ewallet', 'card', 'cash')),
  color TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO wallets (id, name, short, kind, color, is_primary, sort_order, created_at) VALUES
  ('mae', 'MAE Wallet', 'MAE', 'ewallet', '#ca8a04', 1, 1, 1700000000001),
  ('tng', 'TNG eWallet', 'TNG', 'ewallet', '#2563eb', 1, 2, 1700000000002),
  ('rhb', 'RHB Bank', 'RHB', 'bank', '#0891b2', 1, 3, 1700000000003),
  ('islam', 'Bank Islam', 'B.Islam', 'bank', '#be123c', 1, 4, 1700000000004),
  ('cash', 'Cash', 'Cash', 'cash', '#64748b', 0, 99, 1700000000005);

UPDATE transactions SET wallet = 'rhb' WHERE wallet = 'rakyat';
