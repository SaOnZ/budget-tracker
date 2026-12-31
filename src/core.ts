export type WalletId = string;
export type WalletKind = "bank" | "ewallet" | "card" | "cash";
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
}

export interface WalletInput {
  name: string;
  short: string;
  kind: WalletKind;
  color: string;
  primary: boolean;
}

export interface CategoryDef {
  id: CategoryId;
  name: string;
  icon: string;
  color: string;
}

export interface Transaction {
  id: string;
  tx_date: string;
  tx_time: string;
  amount_sen: number;
  reimbursed_sen: number;
  wallet: WalletId;
  category: CategoryId;
  merchant: string;
  note: string;
  source: SourceId;
  audit_id: string;
  created_at: number;
  updated_at: number;
}

export interface TransactionInput {
  id?: string;
  tx_date: string;
  tx_time: string;
  amount_sen: number;
  reimbursed_sen?: number;
  wallet: WalletId;
  category: CategoryId;
  merchant: string;
  note: string;
  source: SourceId;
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
  if (!rules.length) return draft;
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

export const WALLET_KINDS: readonly WalletKind[] = ["bank", "ewallet", "card", "cash"];

export const WALLET_KIND_LABELS: Record<WalletKind, string> = {
  bank: "Bank",
  ewallet: "e-Wallet",
  card: "Card",
  cash: "Cash",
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
  { id: "mae", name: "MAE Wallet", short: "MAE", kind: "ewallet", color: "#ca8a04", primary: true },
  { id: "tng", name: "TNG eWallet", short: "TNG", kind: "ewallet", color: "#2563eb", primary: true },
  { id: "rhb", name: "RHB Bank", short: "RHB", kind: "bank", color: "#0891b2", primary: true },
  { id: "islam", name: "Bank Islam", short: "B.Islam", kind: "bank", color: "#be123c", primary: true },
  { id: "cash", name: "Cash", short: "Cash", kind: "cash", color: "#64748b", primary: false },
];

export const CATEGORIES: CategoryDef[] = [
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

export const WALLET_IDS: readonly string[] = WALLETS.map((w) => w.id);
export const CATEGORY_IDS: readonly CategoryId[] = CATEGORIES.map((c) => c.id);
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

  return { ok: true, data: { name, short, kind, color, primary } };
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
  };
}

export const catOf = (id: string): CategoryDef =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[8];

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

  // 2. Built-in Malaysian aliases (app names, card labels, bundle IDs)
  if (/(?:\brhb\b|rhb\s*bank|rhb\s*mobile|rhbgroup)/.test(low) && wallets.some((w) => w.id === "rhb")) return "rhb";
  if (/(bank\s*islam|b\.?\s*islam|bimb|go\s*by\s*bank\s*islam|bankislam)/.test(low) && wallets.some((w) => w.id === "islam")) return "islam";
  if (/(tng|touch\s*n\s*go|touch\s*['’]?\s*n\s*go|tngdigital|ewallet|rfid)/.test(low) && wallets.some((w) => w.id === "tng")) return "tng";
  if (/(mae|maybank|m2u|maybank2u)/.test(low) && wallets.some((w) => w.id === "mae")) return "mae";
  if (/(cash|tunai)/.test(low) && wallets.some((w) => w.id === "cash")) return "cash";

  // Fallback to default alias even if custom list omitted it
  if (/(?:\brhb\b|rhb\s*bank|rhb\s*mobile|rhbgroup)/.test(low)) return "rhb";
  if (/(bank\s*islam|b\.?\s*islam|bimb|go\s*by\s*bank\s*islam|bankislam)/.test(low)) return "islam";
  if (/(tng|touch\s*n\s*go|touch\s*['’]?\s*n\s*go|tngdigital|ewallet|rfid)/.test(low)) return "tng";
  if (/(mae|maybank|m2u|maybank2u)/.test(low)) return "mae";
  if (/(cash|tunai)/.test(low)) return "cash";

  return wallets[0]?.id ?? "mae";
}

/**
 * Filters out OTP/TAC prompts, marketing promos, incoming transfers, refunds, and e-wallet reloads
 * from iOS bank push notifications so only actual spending alerts get logged.
 */
export function isLikelySpendingNotification(
  text: string
): { ok: true } | { ok: false; reason: string } {
  const cleaned = stripPii(text).toLowerCase();
  if (!cleaned) return { ok: false, reason: "Empty notification" };

  const hasAmount =
    /(?:rm|myr)\s*\d/i.test(cleaned) ||
    /\d+(?:\.\d{1,2})?\s*(?:rm|myr|ringgit)/i.test(cleaned);
  if (!hasAmount) return { ok: false, reason: "No RM amount" };

  const hasCompletedSpend =
    /\b(paid|payment of|payment successful|spent|debited|deducted|charged|purchase of|transaction of|qr pay|duitnow qr|used at|card transaction|debit card|credit card|retail purchase|pos purchase|contactless|wave|apple pay|approved|authorised|authorized|pembayaran|transaksi|bayaran|berjaya|dibelanjakan|ditolak)\b/i.test(
      cleaned
    );
  const isOtpOrAuth =
    /\b(otp|tac|verification code|pac|one-time password|approve|authorise|authorize|secure2u request)\b/i.test(
      cleaned
    );
  if (isOtpOrAuth && !hasCompletedSpend) {
    return { ok: false, reason: "OTP or auth prompt" };
  }

  const isHardPromo =
    /\b(win up to|lucky draw|limited time|exclusive offer|campaign|discount up to|earn up to|promo code|stand a chance|daily check-in|cardmatch|soundbox)\b/i.test(
      cleaned
    );
  if (isHardPromo) return { ok: false, reason: "Promotional alert" };

  // Allow completed payment alerts that mention points/rewards/cashback (e.g. TNG GOrewards)
  const isSoftPromo =
    /\b(cashback|promo|promotion|voucher|reward|rewards|points|congratulations|enjoy up to|save rm|enjoy rm|get rm|min\.?\s*spend|minimum spend|claim your|apply now|subscribe now|sign up|free rm|rebate|per month)\b/i.test(
      cleaned
    );
  if (isSoftPromo && !hasCompletedSpend) return { ok: false, reason: "Promotional alert" };

  const isIncomingOrReload =
    /\b(you received|received rm|credited|incoming|refund|reload successful|top[- ]?up successful|added to your|deposited|salary|bonus|cash[- ]?in)\b/i.test(
      cleaned
    );
  if (isIncomingOrReload) return { ok: false, reason: "Incoming, refund, or reload" };

  const isDeclined =
    /\b(declined|unsuccessful|failed|insufficient balance|insufficient funds|rejected|cancelled|canceled)\b/i.test(
      cleaned
    );
  if (isDeclined) return { ok: false, reason: "Declined or failed transaction" };

  return { ok: true };
}

export function inferCategory(text: string): CategoryId {
  const low = text.toLowerCase();
  if (/(nasi|kopi|coffee|zus|mixue|makan|lunch|dinner|breakfast|teh|mamak|roti|food|drink|tapau|bungkus|familymart|family\s*mart|starbucks|mcd|kfc|ayam|restoran|cafe|boba|tea)/.test(low)) return "food";
  if (/(speedmart|jaya|lotus|mydin|grocery|groceries|barang|dapur|giant|aeon|hero\s*market|kk\s*mart|village\s*grocer|econsave|nsK|pasar)/i.test(low)) return "groceries";
  if (/(petron|petronas|shell|caltex|bhp|minyak|fuel|petrol|toll|tol|rfid|grab|lrt|mrt|ktm|rapidkl|parking|park|setel|touch\s*n\s*go\s*toll)/.test(low)) return "transport";
  if (/(celcom|digi|maxis|umobile|u\s*mobile|unifi|tnb|syabas|air\s*selangor|indah\s*water|bill|bil|electric|water|postpaid|prepaid|wifi|internet|rent|sewa|tm)/.test(low)) return "bills";
  if (/(shopee|lazada|tiktok|uniqlo|mall|beli\s*baju|shopping|padini|h&m|zara|mr\.?\s*diy|daiso|ikea|zalora)/.test(low)) return "shopping";
  if (/(klinik|clinic|pharmacy|farmasi|watsons|guardian|caring|doctor|hospital|ubat|dental|gigi|mediviron|big\s*pharmacy)/.test(low)) return "health";
  if (/(netflix|spotify|cinema|gsc|tgv|wayang|game|steam|playstation|sub|youtube|disney|icloud|apple\s*one|concert)/.test(low)) return "entertainment";
  if (/(mak|ayah|mom|dad|ibu|bapa|family|keluarga|transfer|duit\s*raya|parents|adik|abang|kakak|zakat|sedekah|derma)/.test(low)) return "transfers";
  return "other";
}

export function parseExpenseText(
  raw: string,
  fallbackNow = nowMY(),
  wallets: WalletDef[] = WALLETS
): TransactionInput | null {
  const cleaned = stripPii(raw).slice(0, 1200);
  if (!cleaned) return null;

  const amtMatch =
    cleaned.match(/[-−]?\s*(?:rm|myr)\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/i) ??
    cleaned.match(/(\d{1,6}(?:\.\d{1,2})?)\s*(?:rm|myr|ringgit)/i) ??
    cleaned.match(/\b(\d{1,5}(?:\.\d{1,2})?)\b/);

  const amount_sen = amtMatch ? parseRmToSen(amtMatch[1]) : 0;
  if (amount_sen <= 0 || amount_sen > MAX_AMOUNT_SEN) return null;

  const wallet = inferWalletFromCard(cleaned, wallets);
  const category = inferCategory(cleaned);
  const matchedWallet = walletOf(wallet, wallets);

  // Extract merchant cleanly from multi-line Malaysian receipt OCR text (e.g. TNG, MAE, RHB, BIMB)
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
      const inlineLabel = l.match(/^(?:paid to|pay to|merchant|recipient|transfer to|to|store|shop|outlet)\s*[:\-]?\s+(.{2,80})$/i);
      if (inlineLabel && !/^(rm|myr)\s*\d/i.test(inlineLabel[1]) && !ignoreLine.test(inlineLabel[1].trim())) {
        merchant = inlineLabel[1].trim();
        break;
      }
      if (/(?:rm|myr)\s*\d/i.test(l)) {
        const inlineAt = l.match(/\b(?:at|to|di)\s+(.{2,80})$/i);
        if (inlineAt) {
          const candidate = inlineAt[1]
            .replace(/\s+\b(?:with|using|via|on|from)\b.*$/i, "")
            .trim();
          if (candidate.length >= 2 && !/^(rm|myr)\s*\d/i.test(candidate) && !ignoreLine.test(candidate)) {
            merchant = candidate;
            break;
          }
        }
      }
      if (/^(?:paid to|pay to|merchant|recipient|transfer to|to)$/i.test(l) && lines[i + 1]) {
        const next = lines[i + 1].trim();
        if (!/^(rm|myr)\s*\d/i.test(next) && !ignoreLine.test(next)) {
          merchant = next;
          break;
        }
      }
    }

    if (!merchant) {
      const fallbackLine = lines.find(
        (l) =>
          !ignoreLine.test(l) &&
          !/(?:rm|myr)\s*\d/i.test(l) &&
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
      .replace(/(?:rm|myr)\s*\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?/gi, " ")
      .replace(/\d{1,6}(?:\.\d{1,2})?\s*(?:rm|myr|ringgit)/gi, " ")
      .replace(/\b\d+(?:\.\d{1,2})?\b/g, " ")
      .replace(/\b(pakai|guna|using|via|with|from|rhb\s*bank|rhb|bank\s*islam|bimb|maybank|mae|tng|ewallet|touch\s*n\s*go|cash|tunai|rm|myr|log|spent|bayar|beli|isi|topup|top\s*up|add|record|at|di|ke|for|on|my|i|just|paid|bought)\b/gi, " ");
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

  if (!merchant) merchant = catOf(category).name;
  else merchant = merchant.charAt(0).toUpperCase() + merchant.slice(1);

  return {
    tx_date: fallbackNow.date,
    tx_time: fallbackNow.time,
    amount_sen,
    reimbursed_sen: 0,
    wallet,
    category: inferCategory(`${merchant} ${cleaned}`),
    merchant,
    note: "",
    source: "text_ai",
  };
}

export function validateTransactionInput(
  raw: any,
  defaultSource: SourceId = "manual",
  allowedWalletIds?: readonly string[]
): { ok: true; data: TransactionInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid transaction body" };
  const amount_sen = Number(raw.amount_sen);
  if (!Number.isInteger(amount_sen) || amount_sen <= 0 || amount_sen > MAX_AMOUNT_SEN) {
    return { ok: false, error: "Amount must be a positive number in sen (max RM 1,000,000)" };
  }
  const reimbursed_sen = raw.reimbursed_sen === undefined || raw.reimbursed_sen === null ? 0 : Number(raw.reimbursed_sen);
  if (!Number.isInteger(reimbursed_sen) || reimbursed_sen < 0 || reimbursed_sen > amount_sen) {
    return { ok: false, error: "Reimbursed amount must be between RM 0 and the total amount" };
  }
  const tx_date = raw.tx_date;
  if (!isDate(tx_date)) return { ok: false, error: "Invalid date (expected YYYY-MM-DD)" };
  const tx_time = raw.tx_time;
  if (!isTime(tx_time)) return { ok: false, error: "Invalid time (expected HH:MM)" };
  const walletOk = allowedWalletIds
    ? allowedWalletIds.includes(raw.wallet)
    : isValidWalletId(raw.wallet);
  if (!walletOk) return { ok: false, error: "Invalid wallet" };
  if (!CATEGORY_IDS.includes(raw.category)) return { ok: false, error: "Invalid category" };

  const merchant = typeof raw.merchant === "string" ? raw.merchant.trim().slice(0, 120) : "";
  if (!merchant) return { ok: false, error: "Merchant is required" };
  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 500) : "";
  const source: SourceId = SOURCE_IDS.includes(raw.source) ? raw.source : defaultSource;
  const id = typeof raw.id === "string" && raw.id.trim().length > 0 && raw.id.length <= 64 ? raw.id.trim() : undefined;

  return {
    ok: true,
    data: { id, tx_date, tx_time, amount_sen, reimbursed_sen, wallet: raw.wallet, category: raw.category, merchant, note, source },
  };
}

export function safeCsvCell(value: unknown): string {
  let s = String(value ?? "");
  // Prevent CSV formula injection in Excel / Google Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function transactionsToCsv(list: Transaction[], wallets: WalletDef[] = WALLETS): string {
  const header = ["Date", "Time", "Merchant", "Category", "Wallet", "Amount_RM", "Reimbursed_RM", "Net_RM", "Source", "Note", "Audit_ID"];
  const rows = list.map((t) =>
    [
      t.tx_date,
      t.tx_time,
      t.merchant,
      catOf(t.category).name,
      walletOf(t.wallet, wallets).name,
      (t.amount_sen / 100).toFixed(2),
      ((t.reimbursed_sen ?? 0) / 100).toFixed(2),
      (netSen(t) / 100).toFixed(2),
      SOURCE_LABELS[t.source] ?? t.source,
      t.note,
      t.audit_id,
    ]
      .map(safeCsvCell)
      .join(",")
  );
  return [header.join(","), ...rows].join("\n");
}
