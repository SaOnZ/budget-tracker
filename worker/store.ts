import {
  CATEGORY_IDS,
  WALLETS,
  daysInMonth,
  isValidWalletId,
  netSen,
  nowMY,
  shiftMonth,
  slugifyWalletId,
  type CategoryBudgets,
  type CategoryId,
  type MerchantRule,
  type RecurringBill,
  type SourceId,
  type Transaction,
  type TransactionInput,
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

export async function getSettings(env: Env): Promise<{ monthly_budget_sen: number; ai_confirm_write: boolean }> {
  const rows = await all(env, "SELECT key, value FROM settings");
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const budget = Number(map.monthly_budget_sen ?? 250000);
  return {
    monthly_budget_sen: Number.isInteger(budget) && budget >= 10000 ? budget : 250000,
    ai_confirm_write: map.ai_confirm_write !== "false",
  };
}

export async function saveSettings(
  env: Env,
  patch: { monthly_budget_sen?: number; ai_confirm_write?: boolean }
) {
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
  if (stmts.length) await env.DB.batch(stmts);
  return getSettings(env);
}

function toMinuteEpoch(date: string, time: string): number {
  const ms = Date.parse(`${date}T${time}:00+08:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 60_000) : 0;
}

export async function computeDedupHash(amount_sen: number, wallet: string, tx_date: string, tx_time: string) {
  // 10-minute bucket hash for fast indexed duplicate checks
  const bucket = Math.floor(toMinuteEpoch(tx_date, tx_time) / 10);
  return sha256Hex(`${amount_sen}|${wallet}|${bucket}`);
}

export async function findDuplicate(env: Env, input: TransactionInput): Promise<string | null> {
  const exactBucket = toMinuteEpoch(input.tx_date, input.tx_time);
  const buckets = [
    Math.floor((exactBucket - 10) / 10),
    Math.floor(exactBucket / 10),
    Math.floor((exactBucket + 10) / 10),
  ];
  const hashes = await Promise.all(
    buckets.map((b) => sha256Hex(`${input.amount_sen}|${input.wallet}|${b}`))
  );
  const rows = await all(
    env,
    "SELECT id, tx_date, tx_time FROM transactions WHERE dedup_hash IN (?, ?, ?) AND amount_sen = ? AND wallet = ? LIMIT 10",
    hashes[0],
    hashes[1],
    hashes[2],
    input.amount_sen,
    input.wallet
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
  return {
    id: row.id,
    tx_date: row.tx_date,
    tx_time: row.tx_time,
    amount_sen: Number(row.amount_sen),
    reimbursed_sen: Number(row.reimbursed_sen ?? 0),
    wallet: row.wallet,
    category: row.category,
    merchant,
    note,
    source: row.source as SourceId,
    audit_id: row.audit_id,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

export async function listWallets(env: Env): Promise<WalletDef[]> {
  const rows = await all(
    env,
    "SELECT id, name, short, kind, color, is_primary FROM wallets ORDER BY is_primary DESC, sort_order ASC, created_at ASC"
  );
  if (!rows.length) return WALLETS;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    short: r.short,
    kind: r.kind as WalletKind,
    color: r.color,
    primary: Boolean(r.is_primary),
  }));
}

export async function createWallet(env: Env, input: WalletInput): Promise<WalletDef> {
  const existing = new Set((await all(env, "SELECT id FROM wallets")).map((r) => String(r.id)));
  const base = slugifyWalletId(input.name);
  let id = base;
  let n = 2;
  while (existing.has(id)) {
    id = `${base.slice(0, 26)}-${n++}`;
  }
  const maxOrderRow = (await all(env, "SELECT COALESCE(MAX(sort_order), 10) AS mx FROM wallets WHERE is_primary = 1"))[0];
  const sortOrder = input.primary ? Number(maxOrderRow?.mx ?? 10) + 1 : 98;
  await run(
    env,
    "INSERT INTO wallets (id, name, short, kind, color, is_primary, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    input.name,
    input.short,
    input.kind,
    input.color,
    input.primary ? 1 : 0,
    sortOrder,
    Date.now()
  );
  await writeAudit(env, "wallet_create", "manual", null, `${id}:${input.kind}:${input.name}`);
  return { id, ...input };
}

export async function deleteWallet(
  env: Env,
  id: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (id === "cash") return { ok: false, status: 400, error: "Cash fallback wallet cannot be removed" };
  const found = (await all(env, "SELECT id, name FROM wallets WHERE id = ?", id))[0];
  if (!found) return { ok: false, status: 404, error: "Wallet not found" };
  const used = Number((await all(env, "SELECT COUNT(*) AS cnt FROM transactions WHERE wallet = ?", id))[0]?.cnt ?? 0);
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

export async function listTransactions(
  env: Env,
  opts: { month?: string; wallet?: string; category?: string; limit?: number } = {}
): Promise<Transaction[]> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.month) {
    where.push("tx_date LIKE ?");
    args.push(`${opts.month}-%`);
  }
  if (opts.wallet && isValidWalletId(opts.wallet)) {
    where.push("wallet = ?");
    args.push(opts.wallet);
  }
  if (opts.category && CATEGORY_IDS.includes(opts.category as any)) {
    where.push("category = ?");
    args.push(opts.category);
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
  if (opts.deduplicate) {
    const dupId = await findDuplicate(env, input);
    if (dupId) {
      await writeAudit(env, "dedup_skip", input.source, dupId, `Matched duplicate ${input.wallet} ${input.amount_sen}`);
      return { duplicate: true, id: dupId };
    }
  }

  const now = Date.now();
  const id = input.id ?? "tx_" + randomHex(8);
  const reimbursed_sen = input.reimbursed_sen ?? 0;
  const auditId = await writeAudit(env, "create", input.source, id, `${input.wallet}:${input.category}:${input.amount_sen}`);
  const [merchant_enc, note_enc, dedup_hash] = await Promise.all([
    encryptField(env.DATA_ENCRYPTION_KEY, input.merchant),
    encryptField(env.DATA_ENCRYPTION_KEY, input.note),
    computeDedupHash(input.amount_sen, input.wallet, input.tx_date, input.tx_time),
  ]);

  await run(
    env,
    `INSERT INTO transactions
      (id, tx_date, tx_time, amount_sen, reimbursed_sen, wallet, category, merchant_enc, note_enc, source, dedup_hash, audit_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.tx_date,
    input.tx_time,
    input.amount_sen,
    reimbursed_sen,
    input.wallet,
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
      tx_date: input.tx_date,
      tx_time: input.tx_time,
      amount_sen: input.amount_sen,
      reimbursed_sen,
      wallet: input.wallet,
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
  const reimbursed_sen = input.reimbursed_sen ?? 0;
  const [merchant_enc, note_enc, dedup_hash] = await Promise.all([
    encryptField(env.DATA_ENCRYPTION_KEY, input.merchant),
    encryptField(env.DATA_ENCRYPTION_KEY, input.note),
    computeDedupHash(input.amount_sen, input.wallet, input.tx_date, input.tx_time),
  ]);

  await run(
    env,
    `UPDATE transactions
     SET tx_date = ?, tx_time = ?, amount_sen = ?, reimbursed_sen = ?, wallet = ?, category = ?, merchant_enc = ?, note_enc = ?, dedup_hash = ?, updated_at = ?
     WHERE id = ?`,
    input.tx_date,
    input.tx_time,
    input.amount_sen,
    reimbursed_sen,
    input.wallet,
    input.category,
    merchant_enc,
    note_enc,
    dedup_hash,
    now,
    id
  );
  await writeAudit(env, "update", "manual", id, `${input.wallet}:${input.category}:${input.amount_sen}`);

  return {
    id,
    tx_date: input.tx_date,
    tx_time: input.tx_time,
    amount_sen: input.amount_sen,
    reimbursed_sen,
    wallet: input.wallet,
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
  const txDate = month === my.month ? my.date : `${month}-${String(Math.min(bill.due_day, daysInMonth(month))).padStart(2, "0")}`;
  const saved = await insertTransaction(env, {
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
  const [settings, wallets, category_budgets, bills, rows] = await Promise.all([
    getSettings(env),
    listWallets(env),
    listCategoryBudgets(env),
    all(env, "SELECT amount_sen, active, last_paid_month FROM recurring_bills WHERE active = 1"),
    all(
      env,
      "SELECT tx_date, amount_sen, reimbursed_sen, wallet, category FROM transactions WHERE tx_date LIKE ?",
      `${month}-%`
    ),
  ]);
  const by_wallet: Record<string, number> = Object.fromEntries(wallets.map((w) => [w.id, 0]));
  const by_category: Record<string, number> = Object.fromEntries(CATEGORY_IDS.map((c) => [c, 0]));
  const daily: Record<string, number> = {};
  let total_sen = 0;
  let gross_sen = 0;
  let reimbursed_total_sen = 0;

  for (const r of rows) {
    const gross = Number(r.amount_sen);
    const reimb = Number(r.reimbursed_sen ?? 0);
    const net = netSen({ amount_sen: gross, reimbursed_sen: reimb });
    gross_sen += gross;
    reimbursed_total_sen += reimb;
    total_sen += net;
    by_wallet[r.wallet] = (by_wallet[r.wallet] ?? 0) + net;
    by_category[r.category] = (by_category[r.category] ?? 0) + net;
    daily[r.tx_date] = (daily[r.tx_date] ?? 0) + net;
  }

  let upcoming_bills_sen = 0;
  for (const b of bills) {
    if (b.last_paid_month !== month) upcoming_bills_sen += Number(b.amount_sen);
  }

  const pastMonths: Array<{ month: string; total_sen: number }> = [];
  for (let i = 1; i <= 3; i++) {
    const pm = shiftMonth(month, -i);
    const pr = await all(
      env,
      "SELECT COALESCE(SUM(MAX(0, amount_sen - reimbursed_sen)), 0) AS total FROM transactions WHERE tx_date LIKE ?",
      `${pm}-%`
    );
    pastMonths.push({ month: pm, total_sen: Number(pr[0]?.total ?? 0) });
  }

  const now = nowMY();
  const totalDays = daysInMonth(month);
  const daysLeft = month === now.month ? Math.max(1, totalDays - Number(now.date.slice(8, 10)) + 1) : 0;

  return {
    month,
    total_sen,
    gross_sen,
    reimbursed_total_sen,
    budget_sen: settings.monthly_budget_sen,
    upcoming_bills_sen,
    category_budgets,
    tx_count: rows.length,
    days_left: daysLeft,
    by_wallet,
    by_category,
    daily,
    past_months: pastMonths,
  };
}
