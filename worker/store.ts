import {
  CATEGORY_IDS,
  WALLETS,
  daysInMonth,
  isValidWalletId,
  nowMY,
  shiftMonth,
  slugifyWalletId,
  type SourceId,
  type Transaction,
  type TransactionInput,
  type WalletDef,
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
  const auditId = await writeAudit(env, "create", input.source, id, `${input.wallet}:${input.category}:${input.amount_sen}`);
  const [merchant_enc, note_enc, dedup_hash] = await Promise.all([
    encryptField(env.DATA_ENCRYPTION_KEY, input.merchant),
    encryptField(env.DATA_ENCRYPTION_KEY, input.note),
    computeDedupHash(input.amount_sen, input.wallet, input.tx_date, input.tx_time),
  ]);

  await run(
    env,
    `INSERT INTO transactions
      (id, tx_date, tx_time, amount_sen, wallet, category, merchant_enc, note_enc, source, dedup_hash, audit_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.tx_date,
    input.tx_time,
    input.amount_sen,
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
  const [merchant_enc, note_enc, dedup_hash] = await Promise.all([
    encryptField(env.DATA_ENCRYPTION_KEY, input.merchant),
    encryptField(env.DATA_ENCRYPTION_KEY, input.note),
    computeDedupHash(input.amount_sen, input.wallet, input.tx_date, input.tx_time),
  ]);

  await run(
    env,
    `UPDATE transactions
     SET tx_date = ?, tx_time = ?, amount_sen = ?, wallet = ?, category = ?, merchant_enc = ?, note_enc = ?, dedup_hash = ?, updated_at = ?
     WHERE id = ?`,
    input.tx_date,
    input.tx_time,
    input.amount_sen,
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

export async function getInsights(env: Env, month: string) {
  const [settings, wallets, rows] = await Promise.all([
    getSettings(env),
    listWallets(env),
    all(
      env,
      "SELECT tx_date, amount_sen, wallet, category FROM transactions WHERE tx_date LIKE ?",
      `${month}-%`
    ),
  ]);
  const by_wallet: Record<string, number> = Object.fromEntries(wallets.map((w) => [w.id, 0]));
  const by_category: Record<string, number> = Object.fromEntries(CATEGORY_IDS.map((c) => [c, 0]));
  const daily: Record<string, number> = {};
  let total_sen = 0;

  for (const r of rows) {
    const sen = Number(r.amount_sen);
    total_sen += sen;
    by_wallet[r.wallet] = (by_wallet[r.wallet] ?? 0) + sen;
    by_category[r.category] = (by_category[r.category] ?? 0) + sen;
    daily[r.tx_date] = (daily[r.tx_date] ?? 0) + sen;
  }

  const pastMonths: Array<{ month: string; total_sen: number }> = [];
  for (let i = 1; i <= 3; i++) {
    const pm = shiftMonth(month, -i);
    const pr = await all(
      env,
      "SELECT COALESCE(SUM(amount_sen), 0) AS total FROM transactions WHERE tx_date LIKE ?",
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
    budget_sen: settings.monthly_budget_sen,
    tx_count: rows.length,
    days_left: daysLeft,
    by_wallet,
    by_category,
    daily,
    past_months: pastMonths,
  };
}
