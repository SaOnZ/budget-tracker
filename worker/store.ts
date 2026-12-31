import {
  CATEGORY_IDS,
  INCOME_CATEGORY_IDS,
  TX_TYPES,
  WALLETS,
  daysInMonth,
  isValidWalletId,
  netSen,
  nowMY,
  shiftMonth,
  slugifyWalletId,
  type AccountGroup,
  type AnyCategoryId,
  type CategoryBudgets,
  type CategoryId,
  type GoalKind,
  type MerchantRule,
  type RecurringBill,
  type SavingsGoal,
  type SavingsGoalInput,
  type SourceId,
  type Transaction,
  type TransactionInput,
  type TxType,
  type WalletDef,
  type WalletId,
  type WalletInput,
  type WalletKind,
} from "../src/core.ts";
import { decryptField, encryptField, randomHex, sha256Hex } from "./crypto.ts";
import type { Env } from "./index.ts";

const all = async (env: Env, sql: string, ...args: unknown[]) =>
  (await env.DB.prepare(sql).bind(...args).all<any>()).results;
const run = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();

export async function writeAudit(
  env: Env,
  action: string,
  source: string,
  txId: string | null = null,
  detail: string | null = null
): Promise<string> {
  const id = "aud_" + randomHex(6).toUpperCase();
  await run(
    env,
    "INSERT INTO audit_logs (id, action, source, tx_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    action,
    source,
    txId,
    detail ? detail.slice(0, 200) : null,
    Date.now()
  );
  return id;
}

export async function getAuditLogs(env: Env, limit = 50) {
  return all(
    env,
    "SELECT id, action, source, tx_id, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?",
    Math.min(200, Math.max(1, limit))
  );
}

export interface StoredSettings {
  monthly_budget_sen: number;
  ai_confirm_write: boolean;
  auto_log_income: boolean;
  auto_log_transfers: boolean;
}

export async function getSettings(env: Env): Promise<StoredSettings> {
  const rows = await all(env, "SELECT key, value FROM settings");
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const budget = Number(map.monthly_budget_sen ?? 250000);
  return {
    monthly_budget_sen: Number.isInteger(budget) && budget >= 10000 ? budget : 250000,
    ai_confirm_write: map.ai_confirm_write !== "false",
    auto_log_income: map.auto_log_income !== "false",
    auto_log_transfers: map.auto_log_transfers !== "false",
  };
}

export async function saveSettings(env: Env, patch: Partial<StoredSettings>) {
  const stmts = [];
  if (patch.monthly_budget_sen !== undefined) {
    stmts.push(
      env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('monthly_budget_sen', ?)").bind(
        String(Math.round(patch.monthly_budget_sen))
      )
    );
  }
  if (patch.ai_confirm_write !== undefined) {
    stmts.push(
      env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('ai_confirm_write', ?)").bind(
        patch.ai_confirm_write ? "true" : "false"
      )
    );
  }
  if (patch.auto_log_income !== undefined) {
    stmts.push(
      env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('auto_log_income', ?)").bind(
        patch.auto_log_income ? "true" : "false"
      )
    );
  }
  if (patch.auto_log_transfers !== undefined) {
    stmts.push(
      env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('auto_log_transfers', ?)").bind(
        patch.auto_log_transfers ? "true" : "false"
      )
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  return getSettings(env);
}

function toMinuteEpoch(date: string, time: string): number {
  const ms = Date.parse(`${date}T${time}:00+08:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 60_000) : 0;
}

export async function computeDedupHash(
  amount_sen: number,
  wallet: string,
  tx_date: string,
  tx_time: string,
  tx_type: TxType = "expense"
) {
  const bucket = Math.floor(toMinuteEpoch(tx_date, tx_time) / 10);
  return sha256Hex(`${tx_type}|${amount_sen}|${wallet}|${bucket}`);
}

export async function findDuplicate(env: Env, input: TransactionInput): Promise<string | null> {
  const txType: TxType = input.tx_type ?? "expense";
  const exactBucket = toMinuteEpoch(input.tx_date, input.tx_time);
  const buckets = [
    Math.floor((exactBucket - 10) / 10),
    Math.floor(exactBucket / 10),
    Math.floor((exactBucket + 10) / 10),
  ];
  const hashes = await Promise.all(
    buckets.map((b) => sha256Hex(`${txType}|${input.amount_sen}|${input.wallet}|${b}`))
  );
  // Also check legacy hash format (without tx_type prefix) for backwards compat on expenses
  const legacyHashes =
    txType === "expense"
      ? await Promise.all(buckets.map((b) => sha256Hex(`${input.amount_sen}|${input.wallet}|${b}`)))
      : [];
  const allHashes = [...hashes, ...legacyHashes];
  const placeholders = allHashes.map(() => "?").join(", ");
  const rows = await all(
    env,
    `SELECT id, tx_date, tx_time, tx_type FROM transactions WHERE dedup_hash IN (${placeholders}) AND amount_sen = ? AND wallet = ? AND COALESCE(tx_type, 'expense') = ? LIMIT 10`,
    ...allHashes,
    input.amount_sen,
    input.wallet,
    txType
  );
  for (const r of rows) {
    if (Math.abs(toMinuteEpoch(r.tx_date, r.tx_time) - exactBucket) <= 10) {
      return r.id as string;
    }
  }
  return null;
}

async function decryptRow(env: Env, row: any): Promise<Transaction> {
  const [merchant, note] = await Promise.all([
    decryptField(env.DATA_ENCRYPTION_KEY, row.merchant_enc),
    decryptField(env.DATA_ENCRYPTION_KEY, row.note_enc),
  ]);
  const txType: TxType = TX_TYPES.includes(row.tx_type) ? row.tx_type : "expense";
  return {
    id: row.id,
    tx_type: txType,
    tx_date: row.tx_date,
    tx_time: row.tx_time,
    amount_sen: Number(row.amount_sen),
    reimbursed_sen: Number(row.reimbursed_sen ?? 0),
    wallet: row.wallet,
    to_wallet: (row.to_wallet ?? null) as WalletId | null,
    goal_id: (row.goal_id ?? null) as string | null,
    category: row.category as AnyCategoryId,
    merchant,
    note,
    source: row.source as SourceId,
    audit_id: row.audit_id,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

export async function listWallets(env: Env): Promise<WalletDef[]> {
  const [rows, txRows] = await Promise.all([
    all(
      env,
      "SELECT id, name, short, kind, color, is_primary, COALESCE(opening_balance_sen, 0) AS opening_balance_sen, COALESCE(account_group, 'spendable') AS account_group FROM wallets ORDER BY is_primary DESC, sort_order ASC, created_at ASC"
    ),
    all(
      env,
      "SELECT COALESCE(tx_type, 'expense') AS tx_type, wallet, to_wallet, amount_sen, COALESCE(reimbursed_sen, 0) AS reimbursed_sen FROM transactions"
    ),
  ]);
  if (!rows.length) return WALLETS.map((w) => ({ ...w, balance_sen: w.opening_balance_sen ?? 0 }));

  const deltas: Record<string, number> = {};
  for (const r of rows) deltas[r.id] = 0;
  for (const t of txRows) {
    const gross = Number(t.amount_sen);
    const reimb = Number(t.reimbursed_sen ?? 0);
    const type = String(t.tx_type);
    if (type === "expense") {
      deltas[t.wallet] = (deltas[t.wallet] ?? 0) - netSen({ amount_sen: gross, reimbursed_sen: reimb });
    } else if (type === "income") {
      deltas[t.wallet] = (deltas[t.wallet] ?? 0) + gross;
    } else if (type === "transfer") {
      deltas[t.wallet] = (deltas[t.wallet] ?? 0) - gross;
      if (t.to_wallet) deltas[t.to_wallet] = (deltas[t.to_wallet] ?? 0) + gross;
    } else if (type === "savings") {
      deltas[t.wallet] = (deltas[t.wallet] ?? 0) - gross;
    }
  }

  return rows.map((r) => {
    const opening = Number(r.opening_balance_sen ?? 0);
    return {
      id: r.id,
      name: r.name,
      short: r.short,
      kind: r.kind as WalletKind,
      color: r.color,
      primary: Boolean(r.is_primary),
      opening_balance_sen: opening,
      account_group: (r.account_group ?? "spendable") as AccountGroup,
      balance_sen: opening + (deltas[r.id] ?? 0),
    };
  });
}

export async function createWallet(env: Env, input: WalletInput): Promise<WalletDef> {
  const existing = new Set((await all(env, "SELECT id FROM wallets")).map((r) => String(r.id)));
  const base = slugifyWalletId(input.name);
  let id = base;
  let n = 2;
  while (existing.has(id)) {
    id = `${base.slice(0, 26)}-${n++}`;
  }
  const maxOrderRow = (
    await all(env, "SELECT COALESCE(MAX(sort_order), 10) AS mx FROM wallets WHERE is_primary = 1")
  )[0];
  const sortOrder = input.primary ? Number(maxOrderRow?.mx ?? 10) + 1 : 98;
  const opening = input.opening_balance_sen ?? 0;
  const group: AccountGroup = input.account_group ?? "spendable";
  await run(
    env,
    "INSERT INTO wallets (id, name, short, kind, color, is_primary, sort_order, opening_balance_sen, account_group, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    input.name,
    input.short,
    input.kind,
    input.color,
    input.primary ? 1 : 0,
    sortOrder,
    opening,
    group,
    Date.now()
  );
  await writeAudit(env, "wallet_create", "manual", null, `${id}:${input.kind}:${input.name}`);
  return { id, ...input, opening_balance_sen: opening, account_group: group, balance_sen: opening };
}

export async function reconcileWalletBalance(
  env: Env,
  id: string,
  actualBalanceSen: number
): Promise<WalletDef | null> {
  const wallets = await listWallets(env);
  const target = wallets.find((w) => w.id === id);
  if (!target) return null;
  const currentBalance = target.balance_sen ?? 0;
  const diff = actualBalanceSen - currentBalance;
  const nextOpening = (target.opening_balance_sen ?? 0) + diff;
  await run(env, "UPDATE wallets SET opening_balance_sen = ? WHERE id = ?", nextOpening, id);
  await writeAudit(env, "reconcile", "manual", null, `${id}:${diff >= 0 ? "+" : ""}${diff}`);
  return { ...target, opening_balance_sen: nextOpening, balance_sen: actualBalanceSen };
}

export async function deleteWallet(
  env: Env,
  id: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (id === "cash") return { ok: false, status: 400, error: "Cash fallback wallet cannot be removed" };
  const found = (await all(env, "SELECT id, name FROM wallets WHERE id = ?", id))[0];
  if (!found) return { ok: false, status: 404, error: "Wallet not found" };
  const used = Number(
    (await all(env, "SELECT COUNT(*) AS cnt FROM transactions WHERE wallet = ? OR to_wallet = ?", id, id))[0]?.cnt ?? 0
  );
  if (used > 0) {
    return {
      ok: false,
      status: 409,
      error: "Wallet has existing transactions. Reassign or delete them first.",
    };
  }
  await run(env, "DELETE FROM wallets WHERE id = ?", id);
  await writeAudit(env, "wallet_delete", "manual", null, `${id}:${found.name}`);
  return { ok: true };
}

// === Savings Goals / Tabung & Wealth (AES-256-GCM encrypted names) ===
export async function listSavingsGoals(env: Env): Promise<SavingsGoal[]> {
  const [rows, contribs] = await Promise.all([
    all(env, "SELECT * FROM savings_goals WHERE archived = 0 ORDER BY created_at ASC"),
    all(
      env,
      "SELECT goal_id, COALESCE(SUM(amount_sen), 0) AS total FROM transactions WHERE COALESCE(tx_type, 'expense') = 'savings' AND goal_id IS NOT NULL GROUP BY goal_id"
    ),
  ]);
  const addedMap: Record<string, number> = {};
  for (const c of contribs) addedMap[String(c.goal_id)] = Number(c.total ?? 0);

  return Promise.all(
    rows.map(async (r) => {
      const opening = Number(r.opening_sen ?? 0);
      return {
        id: r.id,
        name: await decryptField(env.DATA_ENCRYPTION_KEY, r.name_enc),
        icon: r.icon || "🎯",
        color: r.color || "#14b8a6",
        kind: (r.kind || "tabung") as GoalKind,
        target_sen: Number(r.target_sen),
        opening_sen: opening,
        current_sen: opening + (addedMap[r.id] ?? 0),
        monthly_plan_sen: Number(r.monthly_plan_sen ?? 0),
        target_date: (r.target_date ?? null) as string | null,
        dividend_rate: r.dividend_rate !== null && r.dividend_rate !== undefined ? Number(r.dividend_rate) : null,
        archived: Boolean(r.archived),
        created_at: Number(r.created_at),
        updated_at: Number(r.updated_at),
      };
    })
  );
}

export async function createSavingsGoal(env: Env, input: Required<SavingsGoalInput>): Promise<SavingsGoal> {
  const id = "goal_" + randomHex(8);
  const now = Date.now();
  const name_enc = await encryptField(env.DATA_ENCRYPTION_KEY, input.name);
  await run(
    env,
    `INSERT INTO savings_goals
      (id, name_enc, icon, color, kind, target_sen, opening_sen, monthly_plan_sen, target_date, dividend_rate, archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    id,
    name_enc,
    input.icon,
    input.color,
    input.kind,
    input.target_sen,
    input.opening_sen,
    input.monthly_plan_sen,
    input.target_date,
    input.dividend_rate,
    now,
    now
  );
  await writeAudit(env, "goal_create", "manual", null, `${input.kind}:${input.target_sen}`);
  return {
    id,
    name: input.name,
    icon: input.icon,
    color: input.color,
    kind: input.kind,
    target_sen: input.target_sen,
    opening_sen: input.opening_sen,
    current_sen: input.opening_sen,
    monthly_plan_sen: input.monthly_plan_sen,
    target_date: input.target_date,
    dividend_rate: input.dividend_rate,
    archived: false,
    created_at: now,
    updated_at: now,
  };
}

export async function updateSavingsGoal(
  env: Env,
  id: string,
  input: Required<SavingsGoalInput>
): Promise<SavingsGoal | null> {
  const existing = (await all(env, "SELECT id, created_at FROM savings_goals WHERE id = ?", id))[0];
  if (!existing) return null;
  const now = Date.now();
  const name_enc = await encryptField(env.DATA_ENCRYPTION_KEY, input.name);
  await run(
    env,
    `UPDATE savings_goals
     SET name_enc = ?, icon = ?, color = ?, kind = ?, target_sen = ?, opening_sen = ?, monthly_plan_sen = ?, target_date = ?, dividend_rate = ?, updated_at = ?
     WHERE id = ?`,
    name_enc,
    input.icon,
    input.color,
    input.kind,
    input.target_sen,
    input.opening_sen,
    input.monthly_plan_sen,
    input.target_date,
    input.dividend_rate,
    now,
    id
  );
  await writeAudit(env, "goal_update", "manual", null, `${id}:${input.target_sen}`);
  const goals = await listSavingsGoals(env);
  return goals.find((g) => g.id === id) ?? null;
}

export async function deleteSavingsGoal(env: Env, id: string): Promise<boolean> {
  const res = await run(env, "DELETE FROM savings_goals WHERE id = ?", id);
  if ((res.meta?.changes ?? 0) === 0) return false;
  await writeAudit(env, "goal_delete", "manual", null, id);
  return true;
}

export async function listTransactions(
  env: Env,
  opts: { month?: string; wallet?: string; category?: string; tx_type?: string; limit?: number } = {}
): Promise<Transaction[]> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.month) {
    where.push("tx_date LIKE ?");
    args.push(`${opts.month}-%`);
  }
  if (opts.wallet && isValidWalletId(opts.wallet)) {
    where.push("(wallet = ? OR to_wallet = ?)");
    args.push(opts.wallet, opts.wallet);
  }
  if (opts.category && (CATEGORY_IDS.includes(opts.category as any) || INCOME_CATEGORY_IDS.includes(opts.category as any) || opts.category === "transfer" || opts.category === "savings")) {
    where.push("category = ?");
    args.push(opts.category);
  }
  if (opts.tx_type && TX_TYPES.includes(opts.tx_type as TxType)) {
    where.push("COALESCE(tx_type, 'expense') = ?");
    args.push(opts.tx_type);
  }
  const lim = Math.min(2000, Math.max(1, opts.limit ?? 500));
  const sql = `SELECT * FROM transactions${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY tx_date DESC, tx_time DESC, created_at DESC LIMIT ?`;
  const rows = await all(env, sql, ...args, lim);
  return Promise.all(rows.map((r) => decryptRow(env, r)));
}

export async function insertTransaction(
  env: Env,
  input: TransactionInput,
  opts: { deduplicate?: boolean } = {}
): Promise<{ duplicate: boolean; id: string; transaction?: Transaction }> {
  const tx_type: TxType = input.tx_type ?? "expense";
  if (opts.deduplicate) {
    const dupId = await findDuplicate(env, { ...input, tx_type });
    if (dupId) {
      await writeAudit(env, "dedup_skip", input.source, dupId, `Matched duplicate ${tx_type} ${input.wallet} ${input.amount_sen}`);
      return { duplicate: true, id: dupId };
    }
  }

  const now = Date.now();
  const id = input.id ?? "tx_" + randomHex(8);
  const reimbursed_sen = tx_type === "expense" ? (input.reimbursed_sen ?? 0) : 0;
  const to_wallet = tx_type === "transfer" ? (input.to_wallet ?? null) : null;
  const goal_id = tx_type === "savings" ? (input.goal_id ?? null) : null;
  const auditAction =
    input.source === "notification" && tx_type === "income"
      ? "income_auto"
      : input.source === "notification" && tx_type === "transfer"
      ? "transfer_auto"
      : "create";
  const auditId = await writeAudit(
    env,
    auditAction,
    input.source,
    id,
    `${tx_type}:${input.wallet}${to_wallet ? "->" + to_wallet : ""}:${input.category}:${input.amount_sen}`
  );
  const [merchant_enc, note_enc, dedup_hash] = await Promise.all([
    encryptField(env.DATA_ENCRYPTION_KEY, input.merchant),
    encryptField(env.DATA_ENCRYPTION_KEY, input.note),
    computeDedupHash(input.amount_sen, input.wallet, input.tx_date, input.tx_time, tx_type),
  ]);

  await run(
    env,
    `INSERT INTO transactions
      (id, tx_type, tx_date, tx_time, amount_sen, reimbursed_sen, wallet, to_wallet, goal_id, category, merchant_enc, note_enc, source, dedup_hash, audit_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    tx_type,
    input.tx_date,
    input.tx_time,
    input.amount_sen,
    reimbursed_sen,
    input.wallet,
    to_wallet,
    goal_id,
    input.category,
    merchant_enc,
    note_enc,
    input.source,
    dedup_hash,
    auditId,
    now,
    now
  );

  return {
    duplicate: false,
    id,
    transaction: {
      id,
      tx_type,
      tx_date: input.tx_date,
      tx_time: input.tx_time,
      amount_sen: input.amount_sen,
      reimbursed_sen,
      wallet: input.wallet,
      to_wallet,
      goal_id,
      category: input.category,
      merchant: input.merchant,
      note: input.note,
      source: input.source,
      audit_id: auditId,
      created_at: now,
      updated_at: now,
    },
  };
}

export async function updateTransaction(
  env: Env,
  id: string,
  input: TransactionInput
): Promise<Transaction | null> {
  const existing = (await all(env, "SELECT id, source, audit_id, created_at FROM transactions WHERE id = ?", id))[0];
  if (!existing) return null;

  const now = Date.now();
  const tx_type: TxType = input.tx_type ?? "expense";
  const reimbursed_sen = tx_type === "expense" ? (input.reimbursed_sen ?? 0) : 0;
  const to_wallet = tx_type === "transfer" ? (input.to_wallet ?? null) : null;
  const goal_id = tx_type === "savings" ? (input.goal_id ?? null) : null;
  const [merchant_enc, note_enc, dedup_hash] = await Promise.all([
    encryptField(env.DATA_ENCRYPTION_KEY, input.merchant),
    encryptField(env.DATA_ENCRYPTION_KEY, input.note),
    computeDedupHash(input.amount_sen, input.wallet, input.tx_date, input.tx_time, tx_type),
  ]);

  await run(
    env,
    `UPDATE transactions
     SET tx_type = ?, tx_date = ?, tx_time = ?, amount_sen = ?, reimbursed_sen = ?, wallet = ?, to_wallet = ?, goal_id = ?, category = ?, merchant_enc = ?, note_enc = ?, dedup_hash = ?, updated_at = ?
     WHERE id = ?`,
    tx_type,
    input.tx_date,
    input.tx_time,
    input.amount_sen,
    reimbursed_sen,
    input.wallet,
    to_wallet,
    goal_id,
    input.category,
    merchant_enc,
    note_enc,
    dedup_hash,
    now,
    id
  );
  await writeAudit(env, "update", "manual", id, `${tx_type}:${input.wallet}:${input.category}:${input.amount_sen}`);

  return {
    id,
    tx_type,
    tx_date: input.tx_date,
    tx_time: input.tx_time,
    amount_sen: input.amount_sen,
    reimbursed_sen,
    wallet: input.wallet,
    to_wallet,
    goal_id,
    category: input.category,
    merchant: input.merchant,
    note: input.note,
    source: existing.source as SourceId,
    audit_id: existing.audit_id,
    created_at: Number(existing.created_at),
    updated_at: now,
  };
}

export async function deleteTransaction(env: Env, id: string): Promise<boolean> {
  const res = await run(env, "DELETE FROM transactions WHERE id = ?", id);
  if ((res.meta?.changes ?? 0) === 0) return false;
  await writeAudit(env, "delete", "manual", id, "Deleted by owner");
  return true;
}

// === Smart Merchant Auto-Rules (AES-256-GCM encrypted patterns) ===
export async function listMerchantRules(env: Env): Promise<MerchantRule[]> {
  const rows = await all(env, "SELECT * FROM merchant_rules ORDER BY created_at DESC");
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      pattern: await decryptField(env.DATA_ENCRYPTION_KEY, r.pattern_enc),
      category: r.category as CategoryId,
      wallet: (r.wallet ?? null) as WalletId | null,
      created_at: Number(r.created_at),
    }))
  );
}

export async function upsertMerchantRule(
  env: Env,
  input: { pattern: string; category: CategoryId; wallet?: WalletId | null }
): Promise<MerchantRule> {
  const clean = input.pattern.trim().slice(0, 60);
  const existing = await listMerchantRules(env);
  const dup = existing.find((r) => r.pattern.toLowerCase() === clean.toLowerCase());
  const now = Date.now();
  const id = dup ? dup.id : "rul_" + randomHex(8);
  const pattern_enc = await encryptField(env.DATA_ENCRYPTION_KEY, clean);

  if (dup) {
    await run(
      env,
      "UPDATE merchant_rules SET pattern_enc = ?, category = ?, wallet = ?, created_at = ? WHERE id = ?",
      pattern_enc,
      input.category,
      input.wallet ?? null,
      now,
      id
    );
  } else {
    await run(
      env,
      "INSERT INTO merchant_rules (id, pattern_enc, category, wallet, created_at) VALUES (?, ?, ?, ?, ?)",
      id,
      pattern_enc,
      input.category,
      input.wallet ?? null,
      now
    );
  }
  await writeAudit(env, "rule_save", "manual", null, `${input.category}${input.wallet ? ":" + input.wallet : ""}`);
  return { id, pattern: clean, category: input.category, wallet: input.wallet ?? null, created_at: now };
}

export async function deleteMerchantRule(env: Env, id: string): Promise<boolean> {
  const res = await run(env, "DELETE FROM merchant_rules WHERE id = ?", id);
  if ((res.meta?.changes ?? 0) === 0) return false;
  await writeAudit(env, "rule_delete", "manual", null, id);
  return true;
}

// === Per-Category Monthly Caps ===
export async function listCategoryBudgets(env: Env): Promise<CategoryBudgets> {
  const rows = await all(env, "SELECT category, limit_sen FROM category_budgets");
  const out: CategoryBudgets = {};
  for (const r of rows) out[r.category] = Number(r.limit_sen);
  return out;
}

export async function setCategoryBudget(
  env: Env,
  category: CategoryId,
  limitSen: number
): Promise<CategoryBudgets> {
  if (limitSen === 0) {
    await run(env, "DELETE FROM category_budgets WHERE category = ?", category);
  } else {
    await run(
      env,
      "INSERT OR REPLACE INTO category_budgets (category, limit_sen, updated_at) VALUES (?, ?, ?)",
      category,
      Math.round(limitSen),
      Date.now()
    );
  }
  await writeAudit(env, "cat_budget", "manual", null, `${category}:${limitSen}`);
  return listCategoryBudgets(env);
}

// === Recurring Bills & Subscriptions (AES-256-GCM encrypted names) ===
export async function listRecurringBills(env: Env): Promise<RecurringBill[]> {
  const rows = await all(env, "SELECT * FROM recurring_bills ORDER BY due_day ASC, created_at ASC");
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      name: await decryptField(env.DATA_ENCRYPTION_KEY, r.name_enc),
      amount_sen: Number(r.amount_sen),
      wallet: r.wallet as WalletId,
      category: r.category as CategoryId,
      due_day: Number(r.due_day),
      active: Boolean(r.active),
      last_paid_month: (r.last_paid_month ?? null) as string | null,
      created_at: Number(r.created_at),
    }))
  );
}

export async function createRecurringBill(
  env: Env,
  input: { name: string; amount_sen: number; wallet: WalletId; category: CategoryId; due_day: number }
): Promise<RecurringBill> {
  const id = "rec_" + randomHex(8);
  const now = Date.now();
  const cleanName = input.name.trim().slice(0, 80);
  const name_enc = await encryptField(env.DATA_ENCRYPTION_KEY, cleanName);
  await run(
    env,
    "INSERT INTO recurring_bills (id, name_enc, amount_sen, wallet, category, due_day, active, last_paid_month, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?)",
    id,
    name_enc,
    input.amount_sen,
    input.wallet,
    input.category,
    input.due_day,
    now
  );
  await writeAudit(env, "bill_create", "manual", null, `${input.category}:${input.amount_sen}`);
  return {
    id,
    name: cleanName,
    amount_sen: input.amount_sen,
    wallet: input.wallet,
    category: input.category,
    due_day: input.due_day,
    active: true,
    last_paid_month: null,
    created_at: now,
  };
}

export async function markRecurringBillPaid(
  env: Env,
  id: string,
  month: string
): Promise<{ bill: RecurringBill; transaction: Transaction } | null> {
  const bills = await listRecurringBills(env);
  const bill = bills.find((b) => b.id === id);
  if (!bill) return null;

  const my = nowMY();
  const txDate =
    month === my.month
      ? my.date
      : `${month}-${String(Math.min(bill.due_day, daysInMonth(month))).padStart(2, "0")}`;
  const saved = await insertTransaction(env, {
    tx_type: "expense",
    tx_date: txDate,
    tx_time: my.time,
    amount_sen: bill.amount_sen,
    reimbursed_sen: 0,
    wallet: bill.wallet,
    category: bill.category,
    merchant: bill.name,
    note: "Recurring bill",
    source: "manual",
  });
  await run(env, "UPDATE recurring_bills SET last_paid_month = ? WHERE id = ?", month, id);
  await writeAudit(env, "bill_paid", "manual", saved.id, month);
  return {
    bill: { ...bill, last_paid_month: month },
    transaction: saved.transaction!,
  };
}

export async function deleteRecurringBill(env: Env, id: string): Promise<boolean> {
  const res = await run(env, "DELETE FROM recurring_bills WHERE id = ?", id);
  if ((res.meta?.changes ?? 0) === 0) return false;
  await writeAudit(env, "bill_delete", "manual", null, id);
  return true;
}

export async function getInsights(env: Env, month: string) {
  const [settings, wallets, goals, category_budgets, bills, rows] = await Promise.all([
    getSettings(env),
    listWallets(env),
    listSavingsGoals(env),
    listCategoryBudgets(env),
    all(env, "SELECT amount_sen, active, last_paid_month FROM recurring_bills WHERE active = 1"),
    all(
      env,
      "SELECT tx_date, COALESCE(tx_type, 'expense') AS tx_type, amount_sen, COALESCE(reimbursed_sen, 0) AS reimbursed_sen, wallet, category FROM transactions WHERE tx_date LIKE ?",
      `${month}-%`
    ),
  ]);
  const by_wallet: Record<string, number> = Object.fromEntries(wallets.map((w) => [w.id, 0]));
  const by_category: Record<string, number> = Object.fromEntries(CATEGORY_IDS.map((c) => [c, 0]));
  const by_income_category: Record<string, number> = Object.fromEntries(INCOME_CATEGORY_IDS.map((c) => [c, 0]));
  const daily: Record<string, number> = {};
  let expense_sen = 0;
  let income_sen = 0;
  let savings_sen = 0;
  let transfer_sen = 0;
  let gross_sen = 0;
  let reimbursed_total_sen = 0;

  for (const r of rows) {
    const type = String(r.tx_type);
    const gross = Number(r.amount_sen);
    const reimb = Number(r.reimbursed_sen ?? 0);
    if (type === "expense") {
      const net = netSen({ amount_sen: gross, reimbursed_sen: reimb });
      gross_sen += gross;
      reimbursed_total_sen += reimb;
      expense_sen += net;
      by_wallet[r.wallet] = (by_wallet[r.wallet] ?? 0) + net;
      by_category[r.category] = (by_category[r.category] ?? 0) + net;
      daily[r.tx_date] = (daily[r.tx_date] ?? 0) + net;
    } else if (type === "income") {
      income_sen += gross;
      by_income_category[r.category] = (by_income_category[r.category] ?? 0) + gross;
    } else if (type === "savings") {
      savings_sen += gross;
    } else if (type === "transfer") {
      transfer_sen += gross;
    }
  }

  const net_flow_sen = income_sen - expense_sen;
  const savings_rate_pct = income_sen > 0 ? Math.round((Math.max(0, net_flow_sen) / income_sen) * 100) : 0;

  let upcoming_bills_sen = 0;
  for (const b of bills) {
    if (b.last_paid_month !== month) upcoming_bills_sen += Number(b.amount_sen);
  }

  // 6-month cash flow trend (oldest -> current selected month)
  const cash_flow_months: Array<{
    month: string;
    income_sen: number;
    expense_sen: number;
    savings_sen: number;
    net_flow_sen: number;
  }> = [];
  for (let i = 5; i >= 0; i--) {
    const pm = shiftMonth(month, -i);
    if (pm === month) {
      cash_flow_months.push({ month: pm, income_sen, expense_sen, savings_sen, net_flow_sen });
      continue;
    }
    const pr = await all(
      env,
      `SELECT
        COALESCE(SUM(CASE WHEN COALESCE(tx_type, 'expense') = 'expense' THEN MAX(0, amount_sen - COALESCE(reimbursed_sen, 0)) ELSE 0 END), 0) AS expense_sen,
        COALESCE(SUM(CASE WHEN tx_type = 'income' THEN amount_sen ELSE 0 END), 0) AS income_sen,
        COALESCE(SUM(CASE WHEN tx_type = 'savings' THEN amount_sen ELSE 0 END), 0) AS savings_sen
       FROM transactions WHERE tx_date LIKE ?`,
      `${pm}-%`
    );
    const inc = Number(pr[0]?.income_sen ?? 0);
    const exp = Number(pr[0]?.expense_sen ?? 0);
    const sav = Number(pr[0]?.savings_sen ?? 0);
    cash_flow_months.push({ month: pm, income_sen: inc, expense_sen: exp, savings_sen: sav, net_flow_sen: inc - exp });
  }

  const pastMonths = cash_flow_months
    .filter((m) => m.month !== month)
    .slice(-3)
    .reverse()
    .map((m) => ({ month: m.month, total_sen: m.expense_sen }));

  let spendable_sen = 0;
  let savings_wealth_sen = 0;
  for (const w of wallets) {
    const bal = w.balance_sen ?? 0;
    if ((w.account_group ?? "spendable") === "spendable") spendable_sen += bal;
    else savings_wealth_sen += bal;
  }
  for (const g of goals) {
    savings_wealth_sen += g.current_sen;
  }
  const net_worth_sen = spendable_sen + savings_wealth_sen;

  const now = nowMY();
  const totalDays = daysInMonth(month);
  const daysLeft = month === now.month ? Math.max(1, totalDays - Number(now.date.slice(8, 10)) + 1) : 0;

  return {
    month,
    total_sen: expense_sen,
    expense_sen,
    income_sen,
    savings_sen,
    transfer_sen,
    net_flow_sen,
    savings_rate_pct,
    spendable_sen,
    savings_wealth_sen,
    net_worth_sen,
    gross_sen,
    reimbursed_total_sen,
    budget_sen: settings.monthly_budget_sen,
    upcoming_bills_sen,
    category_budgets,
    tx_count: rows.length,
    days_left: daysLeft,
    by_wallet,
    by_category,
    by_income_category,
    daily,
    past_months: pastMonths,
    cash_flow_months,
  };
}
