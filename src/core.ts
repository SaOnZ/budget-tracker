export type WalletId = string;
export type WalletKind = "bank" | "ewallet" | "card" | "cash";
export type AccountGroup = "spendable" | "savings" | "wealth";
export type TxType = "expense" | "income" | "transfer" | "savings";
export type GoalKind = "tabung" | "emergency" | "asb" | "tabung_haji" | "fd" | "investment";

export type CategoryId =
  | "food"
  | "groceries"
  | "transport"
  | "bills"
  | "shopping"
  | "health"
  | "entertainment"
  | "transfers"
  | "other";

export type IncomeCategoryId =
  | "salary"
  | "freelance"
  | "dividend"
  | "cashback"
  | "reimburse"
  | "gift";

export type AnyCategoryId = CategoryId | IncomeCategoryId | "transfer" | "savings";

export type SourceId =
  | "manual"
  | "apple_pay"
  | "notification"
  | "duitnow_ai"
  | "receipt_ai"
  | "text_ai"
  | "email_sync"
  | "ai_chat"
  | "mcp";

export interface WalletDef {
  id: WalletId;
  name: string;
  short: string;
  kind: WalletKind;
  color: string;
  primary: boolean;
  opening_balance_sen?: number;
  account_group?: AccountGroup;
  balance_sen?: number;
}

export interface WalletInput {
  name: string;
  short: string;
  kind: WalletKind;
  color: string;
  primary: boolean;
  opening_balance_sen?: number;
  account_group?: AccountGroup;
}

export interface CategoryDef {
  id: AnyCategoryId;
  name: string;
  icon: string;
  color: string;
}

export interface Transaction {
  id: string;
  tx_type: TxType;
  tx_date: string;
  tx_time: string;
  amount_sen: number;
  reimbursed_sen: number;
  wallet: WalletId;
  to_wallet: WalletId | null;
  goal_id: string | null;
  category: AnyCategoryId;
  merchant: string;
  note: string;
  source: SourceId;
  audit_id: string;
  created_at: number;
  updated_at: number;
}

export interface TransactionInput {
  id?: string;
  tx_type?: TxType;
  tx_date: string;
  tx_time: string;
  amount_sen: number;
  reimbursed_sen?: number;
  wallet: WalletId;
  to_wallet?: WalletId | null;
  goal_id?: string | null;
  category: AnyCategoryId;
  merchant: string;
  note: string;
  source: SourceId;
}

export interface SavingsGoal {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: GoalKind;
  target_sen: number;
  opening_sen: number;
  current_sen: number;
  monthly_plan_sen: number;
  target_date: string | null;
  dividend_rate: number | null;
  archived: boolean;
  created_at: number;
  updated_at: number;
}

export interface SavingsGoalInput {
  name: string;
  icon?: string;
  color?: string;
  kind?: GoalKind;
  target_sen: number;
  opening_sen?: number;
  monthly_plan_sen?: number;
  target_date?: string | null;
  dividend_rate?: number | null;
}

export interface MerchantRule {
  id: string;
  pattern: string;
  category: CategoryId;
  wallet: WalletId | null;
  created_at: number;
}

export type CategoryBudgets = Record<string, number>;

export interface RecurringBill {
  id: string;
  name: string;
  amount_sen: number;
  wallet: WalletId;
  category: CategoryId;
  due_day: number;
  active: boolean;
  last_paid_month: string | null;
  created_at: number;
}

export function netSen(tx: { amount_sen: number; reimbursed_sen?: number }): number {
  return Math.max(0, tx.amount_sen - (tx.reimbursed_sen ?? 0));
}

export function applyMerchantRules(draft: TransactionInput, rules: MerchantRule[]): TransactionInput {
  if (!rules.length || (draft.tx_type && draft.tx_type !== "expense")) return draft;
  const hay = `${draft.merchant} ${draft.note}`.toLowerCase();
  const sorted = [...rules].sort((a, b) => b.pattern.length - a.pattern.length);
  for (const r of sorted) {
    const p = r.pattern.toLowerCase().trim();
    if (p.length >= 2 && hay.includes(p)) {
      return {
        ...draft,
        category: r.category,
        wallet: r.wallet ?? draft.wallet,
      };
    }
  }
  return draft;
}

export const TX_TYPES: readonly TxType[] = ["expense", "income", "transfer", "savings"];
export const ACCOUNT_GROUPS: readonly AccountGroup[] = ["spendable", "savings", "wealth"];
export const GOAL_KINDS: readonly GoalKind[] = ["tabung", "emergency", "asb", "tabung_haji", "fd", "investment"];

export const GOAL_KIND_LABELS: Record<GoalKind, string> = {
  tabung: "Tabung",
  emergency: "Emergency",
  asb: "ASB",
  tabung_haji: "Tabung Haji",
  fd: "Fixed Deposit",
  investment: "Investment",
};

export const GOAL_PRESETS: Array<{
  name: string;
  icon: string;
  color: string;
  kind: GoalKind;
  targetRm: string;
  monthlyRm: string;
  dividendRate?: number;
}> = [
  { name: "Emergency Fund", icon: "🛡️", color: "#14b8a6", kind: "emergency", targetRm: "15000", monthlyRm: "500" },
  { name: "ASB Investment", icon: "🏛️", color: "#3b82f6", kind: "asb", targetRm: "25000", monthlyRm: "400", dividendRate: 5.5 },
  { name: "Tabung Haji", icon: "🕌", color: "#10b981", kind: "tabung_haji", targetRm: "10000", monthlyRm: "200", dividendRate: 3.1 },
  { name: "Fixed Deposit", icon: "🏦", color: "#6366f1", kind: "fd", targetRm: "10000", monthlyRm: "500", dividendRate: 3.8 },
  { name: "Raya & Travel", icon: "✈️", color: "#f59e0b", kind: "tabung", targetRm: "3000", monthlyRm: "300" },
];

export const WALLET_KINDS: readonly WalletKind[] = ["bank", "ewallet", "card", "cash"];

export const WALLET_KIND_LABELS: Record<WalletKind, string> = {
  bank: "Bank",
  ewallet: "e-Wallet",
  card: "Card",
  cash: "Cash",
};

export const ACCOUNT_GROUP_LABELS: Record<AccountGroup, string> = {
  spendable: "Spendable",
  savings: "Savings",
  wealth: "Wealth",
};

export const WALLET_COLORS: readonly string[] = [
  "#0891b2",
  "#ca8a04",
  "#2563eb",
  "#be123c",
  "#16a34a",
  "#7c3aed",
  "#ea580c",
  "#db2777",
];

export const WALLETS: WalletDef[] = [
  { id: "mae", name: "MAE Wallet", short: "MAE", kind: "ewallet", color: "#ca8a04", primary: true, account_group: "spendable", opening_balance_sen: 0 },
  { id: "tng", name: "TNG eWallet", short: "TNG", kind: "ewallet", color: "#2563eb", primary: true, account_group: "spendable", opening_balance_sen: 0 },
  { id: "rhb", name: "RHB Bank", short: "RHB", kind: "bank", color: "#0891b2", primary: true, account_group: "spendable", opening_balance_sen: 0 },
  { id: "islam", name: "Bank Islam", short: "B.Islam", kind: "bank", color: "#be123c", primary: true, account_group: "spendable", opening_balance_sen: 0 },
  { id: "cash", name: "Cash", short: "Cash", kind: "cash", color: "#64748b", primary: false, account_group: "spendable", opening_balance_sen: 0 },
];

export const CATEGORIES: Array<CategoryDef & { id: CategoryId }> = [
  { id: "food", name: "Food & Drinks", icon: "🍜", color: "#ea580c" },
  { id: "groceries", name: "Groceries", icon: "🛒", color: "#16a34a" },
  { id: "transport", name: "Transport & Petrol", icon: "⛽", color: "#0284c7" },
  { id: "bills", name: "Bills & Utilities", icon: "💡", color: "#7c3aed" },
  { id: "shopping", name: "Shopping", icon: "🛍️", color: "#db2777" },
  { id: "health", name: "Health & Care", icon: "🩺", color: "#dc2626" },
  { id: "entertainment", name: "Entertainment & Subs", icon: "🎬", color: "#4f46e5" },
  { id: "transfers", name: "Transfers & Family", icon: "💸", color: "#0d9488" },
  { id: "other", name: "Other", icon: "📦", color: "#64748b" },
];

export const INCOME_CATEGORIES: Array<CategoryDef & { id: IncomeCategoryId }> = [
  { id: "salary", name: "Salary", icon: "💼", color: "#10b981" },
  { id: "freelance", name: "Freelance", icon: "💻", color: "#06b6d4" },
  { id: "dividend", name: "Dividend", icon: "📈", color: "#eab308" },
  { id: "cashback", name: "Cashback", icon: "🎁", color: "#a855f7" },
  { id: "reimburse", name: "Split Back", icon: "🤝", color: "#3b82f6" },
  { id: "gift", name: "Gift / Other", icon: "💰", color: "#ec4899" },
];

const TRANSFER_CAT: CategoryDef = { id: "transfer", name: "Transfer", icon: "⇄", color: "#60a5fa" };
const SAVINGS_CAT: CategoryDef = { id: "savings", name: "Savings", icon: "🎯", color: "#fbbf24" };

export const WALLET_IDS: readonly string[] = WALLETS.map((w) => w.id);
export const CATEGORY_IDS: readonly CategoryId[] = CATEGORIES.map((c) => c.id);
export const INCOME_CATEGORY_IDS: readonly IncomeCategoryId[] = INCOME_CATEGORIES.map((c) => c.id);
export const SOURCE_IDS: readonly SourceId[] = [
  "manual",
  "apple_pay",
  "notification",
  "duitnow_ai",
  "receipt_ai",
  "text_ai",
  "email_sync",
  "ai_chat",
  "mcp",
];

export const SOURCE_LABELS: Record<SourceId, string> = {
  manual: "Manual",
  apple_pay: "Apple Pay",
  notification: "Bank Alert",
  duitnow_ai: "DuitNow AI",
  receipt_ai: "Receipt AI",
  text_ai: "Text AI",
  email_sync: "Email Sync",
  ai_chat: "AI Chat",
  mcp: "MCP",
};

export const MAX_AMOUNT_SEN = 100_000_000; // RM 1,000,000.00 safety ceiling

// Approximate fallback MYR rates (1 foreign unit = X MYR) when live FX lookup is offline
export const FALLBACK_MYR_RATES: Record<string, number> = {
  USD: 4.45,
  SGD: 3.32,
  GBP: 5.65,
  EUR: 4.82,
  AUD: 2.88,
  JPY: 0.029,
  THB: 0.13,
  IDR: 0.00028,
  CNY: 0.62,
  HKD: 0.57,
};

export const SUPPORTED_FX_CODES = Object.keys(FALLBACK_MYR_RATES);

export function isValidWalletId(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9][a-z0-9_-]{1,31}$/.test(v);
}

export function slugifyWalletId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  if (base.length >= 2) return base;
  return `wallet-${Date.now().toString(36).slice(-4)}`;
}

export function validateWalletInput(
  raw: any
): { ok: true; data: WalletInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid wallet body" };
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 40) : "";
  if (!name) return { ok: false, error: "Wallet name is required" };

  const rawShort = typeof raw.short === "string" ? raw.short.trim() : "";
  const short = (rawShort || name.split(/\s+/)[0] || name).slice(0, 12);

  const kind: WalletKind = WALLET_KINDS.includes(raw.kind) ? raw.kind : "bank";
  const color =
    typeof raw.color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.color.trim())
      ? raw.color.trim().toLowerCase()
      : WALLET_COLORS[0];
  const primary = typeof raw.primary === "boolean" ? raw.primary : true;
  const account_group: AccountGroup = ACCOUNT_GROUPS.includes(raw.account_group)
    ? raw.account_group
    : "spendable";

  let opening_balance_sen = 0;
  if (raw.opening_balance_sen !== undefined && raw.opening_balance_sen !== null) {
    const ob = Number(raw.opening_balance_sen);
    if (!Number.isInteger(ob) || Math.abs(ob) > MAX_AMOUNT_SEN) {
      return { ok: false, error: "Invalid opening balance" };
    }
    opening_balance_sen = ob;
  }

  return { ok: true, data: { name, short, kind, color, primary, opening_balance_sen, account_group } };
}

export function validateGoalInput(
  raw: any
): { ok: true; data: Required<SavingsGoalInput> } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid goal body" };
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 60) : "";
  if (!name) return { ok: false, error: "Goal name is required" };
  const target_sen = Number(raw.target_sen);
  if (!Number.isInteger(target_sen) || target_sen <= 0 || target_sen > MAX_AMOUNT_SEN) {
    return { ok: false, error: "Target amount must be positive (max RM 1,000,000)" };
  }
  const opening_sen = raw.opening_sen === undefined || raw.opening_sen === null ? 0 : Number(raw.opening_sen);
  if (!Number.isInteger(opening_sen) || opening_sen < 0 || opening_sen > MAX_AMOUNT_SEN) {
    return { ok: false, error: "Opening balance must be RM 0 or higher" };
  }
  const monthly_plan_sen =
    raw.monthly_plan_sen === undefined || raw.monthly_plan_sen === null ? 0 : Number(raw.monthly_plan_sen);
  if (!Number.isInteger(monthly_plan_sen) || monthly_plan_sen < 0 || monthly_plan_sen > MAX_AMOUNT_SEN) {
    return { ok: false, error: "Monthly plan must be RM 0 or higher" };
  }
  const kind: GoalKind = GOAL_KINDS.includes(raw.kind) ? raw.kind : "tabung";
  const icon = typeof raw.icon === "string" && raw.icon.trim() ? raw.icon.trim().slice(0, 8) : "🎯";
  const color =
    typeof raw.color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.color.trim())
      ? raw.color.trim().toLowerCase()
      : "#14b8a6";
  const target_date = typeof raw.target_date === "string" && isDate(raw.target_date) ? raw.target_date : null;
  const dividend_rate =
    raw.dividend_rate !== undefined && raw.dividend_rate !== null && Number.isFinite(Number(raw.dividend_rate))
      ? Math.max(0, Math.min(100, Number(raw.dividend_rate)))
      : null;

  return {
    ok: true,
    data: { name, icon, color, kind, target_sen, opening_sen, monthly_plan_sen, target_date, dividend_rate },
  };
}

export function walletOf(id: string, wallets: WalletDef[] = WALLETS): WalletDef {
  const found = wallets.find((w) => w.id === id) ?? WALLETS.find((w) => w.id === id);
  if (found) return found;
  return {
    id,
    name: id.toUpperCase(),
    short: id.slice(0, 8),
    kind: "bank",
    color: "#64748b",
    primary: false,
    account_group: "spendable",
  };
}

export function catOf(id: string, txType?: TxType): CategoryDef {
  if (txType === "transfer" || id === "transfer") return TRANSFER_CAT;
  if (txType === "savings" || id === "savings") return SAVINGS_CAT;
  if (txType === "income") {
    return INCOME_CATEGORIES.find((c) => c.id === id) ?? INCOME_CATEGORIES[5];
  }
  return (
    CATEGORIES.find((c) => c.id === id) ??
    INCOME_CATEGORIES.find((c) => c.id === id) ??
    CATEGORIES[8]
  );
}

export function resolveCategoryId(raw: unknown, fallbackText = ""): CategoryId {
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (CATEGORY_IDS.includes(trimmed as CategoryId)) return trimmed as CategoryId;
    const stripped = trimmed.replace(/^[^\p{L}\p{N}]+/u, "").trim();
    if (stripped) {
      const byName = CATEGORIES.find(
        (c) =>
          c.name.toLowerCase() === stripped ||
          stripped.includes(c.name.toLowerCase()) ||
          c.name.toLowerCase().startsWith(stripped)
      );
      if (byName) return byName.id;
    }
  }
  return inferCategory(fallbackText);
}

export function rm(sen: number): string {
  const safe = Number.isFinite(sen) ? Math.round(sen) : 0;
  const abs = Math.abs(safe) / 100;
  const formatted = abs.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${safe < 0 ? "−" : ""}RM ${formatted}`;
}

export function parseRmToSen(val: unknown): number {
  if (typeof val === "number") {
    if (!Number.isFinite(val) || val <= 0) return 0;
    return Math.round(val * 100);
  }
  if (typeof val !== "string") return 0;
  const cleaned = val.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

/**
 * Parses MYR amounts first, or converts supported foreign currency amounts (e.g. USD 1.10, SGD 12.50) to MYR sen.
 */
export function parseCurrencyAmountToMyrSen(
  text: string,
  fxRates: Record<string, number> = FALLBACK_MYR_RATES
): { amount_sen: number; currency: string; original_amount: number | null; raw_match: string } | null {
  const myrMatch =
    text.match(/[-−]?\s*(?:rm|myr)\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/i) ??
    text.match(/(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:rm|myr|ringgit)/i);
  if (myrMatch) {
    const sen = parseRmToSen(myrMatch[1]);
    if (sen > 0 && sen <= MAX_AMOUNT_SEN) {
      return { amount_sen: sen, currency: "MYR", original_amount: null, raw_match: myrMatch[0] };
    }
  }

  const codes = SUPPORTED_FX_CODES.join("|");
  const fxBefore = new RegExp(`[-−]?\\s*\\b(${codes})\\s*(\\d{1,6}(?:,\\d{3})*(?:\\.\\d{1,2})?)\\b`, "i");
  const fxAfter = new RegExp(`\\b(\\d{1,6}(?:,\\d{3})*(?:\\.\\d{1,2})?)\\s*(${codes})\\b`, "i");
  const m1 = text.match(fxBefore);
  const m2 = !m1 ? text.match(fxAfter) : null;
  if (m1 || m2) {
    const code = (m1 ? m1[1] : m2![2]).toUpperCase();
    const numStr = (m1 ? m1[2] : m2![1]).replace(/,/g, "");
    const orig = Number(numStr);
    const rate = fxRates[code] ?? FALLBACK_MYR_RATES[code];
    if (Number.isFinite(orig) && orig > 0 && Number.isFinite(rate) && rate > 0) {
      const sen = Math.max(1, Math.round(orig * rate * 100));
      if (sen <= MAX_AMOUNT_SEN) {
        return { amount_sen: sen, currency: code, original_amount: orig, raw_match: (m1 ?? m2)![0] };
      }
    }
  }

  return null;
}

export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

export function isMonth(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return false;
  return true;
}

export function isTime(v: unknown): v is string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export function nowMY(date = new Date()): { date: string; time: string; month: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hr = get("hour") === "24" ? "00" : get("hour");
  const d = `${get("year")}-${get("month")}-${get("day")}`;
  return { date: d, time: `${hr}:${get("minute")}`, month: d.slice(0, 7) };
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatMonthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, 15));
  return d.toLocaleDateString("en-MY", { month: "short", year: "numeric", timeZone: "UTC" });
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Redacts common PII & financial identifiers before sending text to external AI APIs or logs.
 */
export function stripPii(text: string): string {
  return text
    .replace(/\b\d{6}-\d{2}-\d{4}\b/g, "[IC_REDACTED]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL_REDACTED]")
    .replace(/(?:\+?60|0)1\d[ -]?\d{3,4}[ -]?\d{4}\b/g, "[PHONE_REDACTED]")
    .replace(/\b\d(?:[ -]?\d){9,18}\b/g, "[ACCOUNT_REDACTED]")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function inferWalletFromCard(label: string, wallets: WalletDef[] = WALLETS): WalletId {
  const low = label.toLowerCase();

  // 1. Check dynamic user-configured wallets first (longest names win so "Bank Islam" beats "Bank")
  const candidates = [...wallets].sort((a, b) => b.name.length - a.name.length);
  for (const w of candidates) {
    const nameLow = w.name.toLowerCase().trim();
    const shortLow = w.short.toLowerCase().trim();
    const idLow = w.id.toLowerCase().trim();
    if (nameLow.length >= 2 && new RegExp(`\\b${escapeRegExp(nameLow)}\\b`).test(low)) return w.id;
    if (shortLow.length >= 2 && new RegExp(`\\b${escapeRegExp(shortLow)}\\b`).test(low)) return w.id;
    if (idLow.length >= 3 && new RegExp(`\\b${escapeRegExp(idLow)}\\b`).test(low)) return w.id;
  }

  // 2. Built-in Malaysian aliases mapped only to wallets that currently exist
  if (/(?:\brhb\b|rhb\s*bank|rhb\s*mobile|rhbgroup)/.test(low) && wallets.some((w) => w.id === "rhb")) return "rhb";
  if (/(bank\s*islam|b\.?\s*islam|bimb|go\s*by\s*bank\s*islam|bankislam)/.test(low) && wallets.some((w) => w.id === "islam")) return "islam";
  if (/(tng|touch\s*n\s*go|touch\s*['’]?\s*n\s*go|tngdigital|ewallet|rfid)/.test(low) && wallets.some((w) => w.id === "tng")) return "tng";
  if (/(mae|maybank|m2u|maybank2u)/.test(low) && wallets.some((w) => w.id === "mae")) return "mae";
  if (/(cash|tunai)/.test(low) && wallets.some((w) => w.id === "cash")) return "cash";

  // Fallback for unit tests using static WALLETS list
  if (wallets === WALLETS) {
    if (/(?:\brhb\b|rhb\s*bank|rhb\s*mobile|rhbgroup)/.test(low)) return "rhb";
    if (/(bank\s*islam|b\.?\s*islam|bimb|go\s*by\s*bank\s*islam|bankislam)/.test(low)) return "islam";
    if (/(tng|touch\s*n\s*go|touch\s*['’]?\s*n\s*go|tngdigital|ewallet|rfid)/.test(low)) return "tng";
    if (/(mae|maybank|m2u|maybank2u)/.test(low)) return "mae";
    if (/(cash|tunai)/.test(low)) return "cash";
  }

  return wallets[0]?.id ?? "rhb";
}

export type NotificationClassification =
  | { ok: true; tx_type: "expense" | "income" | "transfer" }
  | { ok: false; reason: string };

/**
 * Two-layer strict notification classifier:
 *  Layer 1: Hard-reject ads, loans, promos, surveys, OTP/auth prompts, and declined alerts (even if RM amount exists).
 *  Layer 2: Positive allowlist — MUST match a real completed transfer, income, or spending signature.
 */
export function classifyNotification(text: string): NotificationClassification {
  const cleaned = stripPii(text).toLowerCase();
  if (!cleaned) return { ok: false, reason: "Empty notification" };

  // Must contain a MYR or supported foreign currency amount
  const hasCurrencyAmount = parseCurrencyAmountToMyrSen(cleaned) !== null;
  if (!hasCurrencyAmount) return { ok: false, reason: "No currency amount" };

  // Layer 1A: Declined / failed transactions
  if (
    /\b(declined|unsuccessful|failed|insufficient balance|insufficient funds|rejected|cancelled|canceled)\b/i.test(
      cleaned
    )
  ) {
    return { ok: false, reason: "Declined or failed transaction" };
  }

  // Layer 1B: Hard marketing / loans / upsells / surveys / non-transaction ads (blocks even with RM numbers!)
  const isHardAd =
    /\b(gopinjam|cashloan|personal loan|borrow up to|credit limit|pre[- ]?approved|goinvest|carinsure|insure your|protect your|cardmatch|soundbox|refer a friend|invite friends|balance is low|reload now|save duitnow|win up to|stand a chance|lucky draw|limited time|exclusive offer|campaign|discount up to|earn up to|promo code|daily check[- ]?in|subscribe now|sign up|apply now|claim your|unlock|starting from rm|as low as rm|for only rm|just rm\s*\d|save rm|enjoy rm|get rm\s*\d|up to rm\s*\d|min\.?\s*spend|minimum spend|free rm|rebate up to|per month|survey|feedback|rate your|new feature|switch to|try now|explore now|tap here|click here|find out|learn more|don't miss|last chance|hurry|psst)\b/i.test(
      cleaned
    ) ||
    /\bfrom\s+(?:rm|myr)\s*\d/i.test(cleaned) ||
    /\/\s*(?:month|mo|yr|year)\b/i.test(cleaned);
  if (isHardAd) {
    return { ok: false, reason: "Promotional or ad alert" };
  }

  // Layer 1C: OTP / authorization requests (not completed transactions)
  const hasCompletedSpendWord =
    /\b(you (?:have )?paid|you (?:have )?spent|you have performed a transaction|payment of|payment (?:was )?successful|successful(?:ly)? paid|paid (?:rm|myr|usd|sgd|eur|gbp|aud|jpy|thb)|(?:rm|myr|usd|sgd|eur|gbp)\s*[\d.,]+\s*paid|debited|deducted|charged|purchase of|retail purchase|pos purchase|card transaction|transaction of|spent (?:rm|myr|usd|sgd|eur|gbp)|duitnow qr|qr pay|used at|has been approved|approved at|pembayaran|bayaran|transaksi|ditolak|dibelanjakan|auto[- ]?debit|toll|rfid)\b/i.test(
      cleaned
    );
  const isOtpOrAuth =
    /\b(otp|tac|verification code|pac|one-time password|transaction to approve|pending authorisation|pending authorization|approve or reject|secure2u request|authorise this|authorize this)\b/i.test(
      cleaned
    );
  if (isOtpOrAuth && !hasCompletedSpendWord) {
    return { ok: false, reason: "OTP or auth prompt" };
  }

  // Layer 1D: Soft promo terms blocked unless paired with an explicit completed transaction verb
  const isSoftPromo =
    /\b(cashback|promo|promotion|voucher|reward|rewards|points|congratulations|enjoy up to|get\s+\d+%|earn\s+\d+\s*(?:points|pts))\b/i.test(
      cleaned
    );

  // Layer 2A: Reload / internal wallet transfer
  const isReloadTransfer =
    /\b(reload successful|successfully reloaded|top[- ]?up successful|successfully topped up|auto[- ]?reload of|cash[- ]?in successful|added (?:rm|myr)\s*[\d.,]+.*to your|transferred (?:rm|myr)\s*[\d.,]+.*to your own)\b/i.test(
      cleaned
    );
  if (isReloadTransfer && !isSoftPromo) {
    return { ok: true, tx_type: "transfer" };
  }

  // Layer 2B: Incoming money / salary / refund / dividend
  const isIncome =
    /\b(you (?:have )?received|received (?:rm|myr)|credited|salary|incoming (?:duitnow|transfer)|refund(?:ed)?|dividend|deposited|allowance)\b/i.test(
      cleaned
    );
  if (isIncome && !hasCompletedSpendWord && !/\b(points|pts|reward|rewards|voucher|promo)\b/i.test(cleaned)) {
    return { ok: true, tx_type: "income" };
  }

  // Layer 2C: Confirmed expense / Apple Wallet alert
  const isAppleWalletAlert = /^(?:wallet|apple\s*wallet)\b/im.test(cleaned);
  if (isAppleWalletAlert && !isSoftPromo) {
    return { ok: true, tx_type: "expense" };
  }
  if (hasCompletedSpendWord) {
    // Allow completed payment alerts that also mention points/rewards (e.g. TNG GOrewards)
    return { ok: true, tx_type: "expense" };
  }

  return { ok: false, reason: "Not a confirmed transaction alert" };
}

/**
 * Compatibility wrapper returning true only for confirmed spending alerts.
 */
export function isLikelySpendingNotification(
  text: string
): { ok: true } | { ok: false; reason: string } {
  const res = classifyNotification(text);
  if (res.ok && res.tx_type === "expense") return { ok: true };
  if (res.ok) return { ok: false, reason: `Detected ${res.tx_type}, not expense` };
  return res;
}

export function inferCategory(text: string): CategoryId {
  const low = text.toLowerCase();
  if (/(nasi|kopi|coffee|zus|mixue|makan|lunch|dinner|breakfast|teh|mamak|roti|food|drink|tapau|bungkus|familymart|family\s*mart|starbucks|mcd|kfc|ayam|restoran|cafe|boba|tea)/.test(low)) return "food";
  if (/(speedmart|jaya|lotus|mydin|grocery|groceries|barang|dapur|giant|aeon|hero\s*market|kk\s*mart|village\s*grocer|econsave|nsk|pasar)/i.test(low)) return "groceries";
  if (/(petron|petronas|shell|caltex|bhp|minyak|fuel|petrol|toll|tol|rfid|grab|lrt|mrt|ktm|rapidkl|parking|park|setel|touch\s*n\s*go\s*toll)/.test(low)) return "transport";
  if (/(celcom|digi|maxis|umobile|u\s*mobile|unifi|tnb|syabas|air\s*selangor|indah\s*water|bill|bil|electric|water|postpaid|prepaid|wifi|internet|rent|sewa|tm)/.test(low)) return "bills";
  if (/(shopee|lazada|tiktok|uniqlo|mall|beli\s*baju|shopping|padini|h&m|zara|mr\.?\s*diy|daiso|ikea|zalora)/.test(low)) return "shopping";
  if (/(klinik|clinic|pharmacy|farmasi|watsons|guardian|caring|doctor|hospital|ubat|dental|gigi|mediviron|big\s*pharmacy)/.test(low)) return "health";
  if (/(netflix|spotify|cinema|gsc|tgv|wayang|game|steam|playstation|sub|youtube|disney|icloud|apple\s*one|concert)/.test(low)) return "entertainment";
  if (/(mak|ayah|mom|dad|ibu|bapa|family|keluarga|transfer|duit\s*raya|parents|adik|abang|kakak|zakat|sedekah|derma)/.test(low)) return "transfers";
  return "other";
}

export function inferIncomeCategory(text: string): IncomeCategoryId {
  const low = text.toLowerCase();
  if (/(salary|gaji|payroll|wages|allowance|elaun)/.test(low)) return "salary";
  if (/(dividend|dividen|hibah|interest|faedah|profit|profit\s*rate)/.test(low)) return "dividend";
  if (/(cashback|rebate|pulangan)/.test(low)) return "cashback";
  if (/(refund|reimburse|split|bayar\s*balik)/.test(low)) return "reimburse";
  if (/(freelance|invoice|client|project|commission|komisen|bonus|side)/.test(low)) return "freelance";
  return "gift";
}

export function parseExpenseText(
  raw: string,
  fallbackNow = nowMY(),
  wallets: WalletDef[] = WALLETS,
  fxRates: Record<string, number> = FALLBACK_MYR_RATES,
  txType: TxType = "expense"
): TransactionInput | null {
  const cleaned = stripPii(raw).slice(0, 1200);
  if (!cleaned) return null;

  let fx = parseCurrencyAmountToMyrSen(cleaned, fxRates);
  if (!fx) {
    // Allow plain numeric fallback for quick manual natural text like "nasi lemak 12.50 mae"
    const plain = cleaned.match(/\b(\d{1,5}(?:\.\d{1,2})?)\b/);
    const sen = plain ? parseRmToSen(plain[1]) : 0;
    if (sen <= 0 || sen > MAX_AMOUNT_SEN) return null;
    fx = { amount_sen: sen, currency: "MYR", original_amount: null, raw_match: plain![0] };
  }

  const wallet = inferWalletFromCard(cleaned, wallets);
  const category: AnyCategoryId =
    txType === "income"
      ? inferIncomeCategory(cleaned)
      : txType === "transfer"
      ? "transfer"
      : txType === "savings"
      ? "savings"
      : inferCategory(cleaned);
  const matchedWallet = walletOf(wallet, wallets);

  // Extract merchant cleanly from multi-line Malaysian receipt / Apple Wallet / bank alert text
  let merchant = "";
  if (cleaned.includes("\n")) {
    const lines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2);
    const ignoreLine =
      /^(payment successful|successful|completed|duitnow|duitnow qr|qr pay|touch\s*['’]?\s*n\s*go|tng\s*ewallet|mae|maybank|maybank2u|rhb|rhb\s*bank|rhb\s*mobile\s*banking|rhb\s*debit|rhb\s*bank\s*debit|rhb\s*credit|bank\s*islam|bank\s*islam\s*card\s*alert|bimb|bimb\s*mobile|apple\s*wallet|apple\s*pay|card\s*alert|debit\s*card|credit\s*card|approved|authorised|authorized|done|share|receipt|date|time|ref|reference|status|transaction|amount|total|paid from|from|e-?wallet|balance|thank you|go\s*rewards|wallet|method|details|id)$/i;

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const inlineLabel = l.match(/^(?:paid to|pay to|merchant|recipient|transfer to|to|store|shop|outlet|from)\s*[:\-]?\s+(.{2,80})$/i);
      if (inlineLabel && !/^(rm|myr|usd|sgd|eur|gbp)\s*\d/i.test(inlineLabel[1]) && !ignoreLine.test(inlineLabel[1].trim())) {
        merchant = inlineLabel[1].trim();
        break;
      }
      if (/(?:rm|myr|usd|sgd|eur|gbp|aud|jpy|thb)\s*\d/i.test(l)) {
        const inlineAt = l.match(/\b(?:at|to|di)\s+(.{2,80})$/i);
        if (inlineAt) {
          const candidate = inlineAt[1]
            .replace(/\s+\b(?:with|using|via|on|from)\b.*$/i, "")
            .trim();
          if (candidate.length >= 2 && !/^(rm|myr|usd|sgd)\s*\d/i.test(candidate) && !ignoreLine.test(candidate)) {
            merchant = candidate;
            break;
          }
        }
      }
      if (/^(?:paid to|pay to|merchant|recipient|transfer to|to)$/i.test(l) && lines[i + 1]) {
        const next = lines[i + 1].trim();
        if (!/^(rm|myr|usd|sgd)\s*\d/i.test(next) && !ignoreLine.test(next)) {
          merchant = next;
          break;
        }
      }
    }

    if (!merchant) {
      const fallbackLine = lines.find(
        (l) =>
          !ignoreLine.test(l) &&
          !/(?:rm|myr|usd|sgd|eur|gbp|aud|jpy|thb)\s*\d/i.test(l) &&
          !/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/.test(l) &&
          !/^\d{1,2}:\d{2}/.test(l) &&
          !/^[\d\s\-:]+$/.test(l) &&
          !/\[[A-Z_]+REDACTED\]/.test(l) &&
          /[a-zA-Z]{2,}/.test(l)
      );
      if (fallbackLine) merchant = fallbackLine;
    }
  }

  if (!merchant) {
    merchant = cleaned
      .replace(/(?:rm|myr|usd|sgd|eur|gbp|aud|jpy|thb|idr|cny|hkd)\s*\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?/gi, " ")
      .replace(/\d{1,6}(?:\.\d{1,2})?\s*(?:rm|myr|ringgit|usd|sgd|eur|gbp|aud|jpy|thb)/gi, " ")
      .replace(/\b\d+(?:\.\d{1,2})?\b/g, " ")
      .replace(/\b(pakai|guna|using|via|with|from|rhb\s*bank|rhb|bank\s*islam|bimb|maybank|mae|tng|ewallet|touch\s*n\s*go|cash|tunai|rm|myr|log|spent|bayar|beli|isi|topup|top\s*up|add|record|at|di|ke|for|on|my|i|just|paid|bought|received|credited|you|have)\b/gi, " ");
  }

  if (matchedWallet.name.length >= 2) {
    merchant = merchant.replace(new RegExp(`\\b${escapeRegExp(matchedWallet.name)}\\b`, "gi"), " ");
  }
  if (matchedWallet.short.length >= 2) {
    merchant = merchant.replace(new RegExp(`\\b${escapeRegExp(matchedWallet.short)}\\b`, "gi"), " ");
  }

  merchant = merchant
    .replace(/[^\p{L}\p{N}\s'&.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  if (!merchant) merchant = catOf(category, txType).name;
  else merchant = merchant.charAt(0).toUpperCase() + merchant.slice(1);

  const note =
    fx.currency !== "MYR" && fx.original_amount !== null
      ? `Orig: ${fx.currency} ${fx.original_amount.toFixed(2)}`
      : "";

  return {
    tx_type: txType,
    tx_date: fallbackNow.date,
    tx_time: fallbackNow.time,
    amount_sen: fx.amount_sen,
    reimbursed_sen: 0,
    wallet,
    to_wallet: null,
    goal_id: null,
    category: txType === "expense" ? inferCategory(`${merchant} ${cleaned}`) : category,
    merchant,
    note,
    source: "text_ai",
  };
}

export function validateTransactionInput(
  raw: any,
  defaultSource: SourceId = "manual",
  allowedWalletIds?: readonly string[]
): { ok: true; data: TransactionInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid transaction body" };
  const tx_type: TxType = TX_TYPES.includes(raw.tx_type) ? raw.tx_type : "expense";

  const amount_sen = Number(raw.amount_sen);
  if (!Number.isInteger(amount_sen) || amount_sen <= 0 || amount_sen > MAX_AMOUNT_SEN) {
    return { ok: false, error: "Amount must be a positive number in sen (max RM 1,000,000)" };
  }
  const reimbursed_sen =
    tx_type === "expense" && raw.reimbursed_sen !== undefined && raw.reimbursed_sen !== null
      ? Number(raw.reimbursed_sen)
      : 0;
  if (!Number.isInteger(reimbursed_sen) || reimbursed_sen < 0 || reimbursed_sen > amount_sen) {
    return { ok: false, error: "Reimbursed amount must be between RM 0 and the total amount" };
  }
  const tx_date = raw.tx_date;
  if (!isDate(tx_date)) return { ok: false, error: "Invalid date (expected YYYY-MM-DD)" };
  const tx_time = raw.tx_time;
  if (!isTime(tx_time)) return { ok: false, error: "Invalid time (expected HH:MM)" };

  const walletOk = allowedWalletIds ? allowedWalletIds.includes(raw.wallet) : isValidWalletId(raw.wallet);
  if (!walletOk) return { ok: false, error: "Invalid wallet" };

  let to_wallet: WalletId | null = null;
  if (tx_type === "transfer") {
    const toOk = allowedWalletIds ? allowedWalletIds.includes(raw.to_wallet) : isValidWalletId(raw.to_wallet);
    if (!toOk) return { ok: false, error: "Destination wallet is required for transfers" };
    if (raw.to_wallet === raw.wallet) return { ok: false, error: "Source and destination wallets must differ" };
    to_wallet = raw.to_wallet;
  }

  let goal_id: string | null = null;
  if (tx_type === "savings" && typeof raw.goal_id === "string" && raw.goal_id.trim()) {
    goal_id = raw.goal_id.trim().slice(0, 64);
  }

  let category: AnyCategoryId;
  if (tx_type === "transfer") {
    category = "transfer";
  } else if (tx_type === "savings") {
    category = "savings";
  } else if (tx_type === "income") {
    if (!INCOME_CATEGORY_IDS.includes(raw.category)) {
      return { ok: false, error: "Invalid income category" };
    }
    category = raw.category;
  } else {
    if (!CATEGORY_IDS.includes(raw.category)) return { ok: false, error: "Invalid category" };
    category = raw.category;
  }

  const merchant = typeof raw.merchant === "string" ? raw.merchant.trim().slice(0, 120) : "";
  if (!merchant) return { ok: false, error: "Merchant or description is required" };
  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 500) : "";
  const source: SourceId = SOURCE_IDS.includes(raw.source) ? raw.source : defaultSource;
  const id = typeof raw.id === "string" && raw.id.trim().length > 0 && raw.id.length <= 64 ? raw.id.trim() : undefined;

  return {
    ok: true,
    data: {
      id,
      tx_type,
      tx_date,
      tx_time,
      amount_sen,
      reimbursed_sen,
      wallet: raw.wallet,
      to_wallet,
      goal_id,
      category,
      merchant,
      note,
      source,
    },
  };
}

export function safeCsvCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function transactionsToCsv(list: Transaction[], wallets: WalletDef[] = WALLETS): string {
  const header = [
    "Date",
    "Time",
    "Type",
    "Merchant",
    "Category",
    "Wallet",
    "To_Wallet",
    "Amount_RM",
    "Reimbursed_RM",
    "Net_RM",
    "Source",
    "Note",
    "Audit_ID",
  ];
  const rows = list.map((t) => {
    const type = t.tx_type ?? "expense";
    return [
      t.tx_date,
      t.tx_time,
      type,
      t.merchant,
      catOf(t.category, type).name,
      walletOf(t.wallet, wallets).name,
      t.to_wallet ? walletOf(t.to_wallet, wallets).name : "",
      (t.amount_sen / 100).toFixed(2),
      ((t.reimbursed_sen ?? 0) / 100).toFixed(2),
      (type === "expense" ? netSen(t) / 100 : t.amount_sen / 100).toFixed(2),
      SOURCE_LABELS[t.source] ?? t.source,
      t.note,
      t.audit_id,
    ]
      .map(safeCsvCell)
      .join(",");
  });
  return [header.join(","), ...rows].join("\n");
}
