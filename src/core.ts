export type WalletId = "mae" | "tng" | "rakyat" | "islam" | "cash";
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
  wallet: WalletId;
  category: CategoryId;
  merchant: string;
  note: string;
  source: SourceId;
}

export const WALLETS: WalletDef[] = [
  { id: "mae", name: "MAE Wallet", short: "MAE", color: "#ca8a04", primary: true },
  { id: "tng", name: "TNG eWallet", short: "TNG", color: "#2563eb", primary: true },
  { id: "rakyat", name: "Bank Rakyat", short: "B.Rakyat", color: "#ea580c", primary: true },
  { id: "islam", name: "Bank Islam", short: "B.Islam", color: "#be123c", primary: true },
  { id: "cash", name: "Cash", short: "Cash", color: "#64748b", primary: false },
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

export const WALLET_IDS: readonly WalletId[] = WALLETS.map((w) => w.id);
export const CATEGORY_IDS: readonly CategoryId[] = CATEGORIES.map((c) => c.id);
export const SOURCE_IDS: readonly SourceId[] = [
  "manual",
  "apple_pay",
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
  duitnow_ai: "DuitNow AI",
  receipt_ai: "Receipt AI",
  text_ai: "Text AI",
  email_sync: "Email Sync",
  ai_chat: "AI Chat",
  mcp: "MCP",
};

export const MAX_AMOUNT_SEN = 100_000_000; // RM 1,000,000.00 safety ceiling

export const walletOf = (id: string): WalletDef =>
  WALLETS.find((w) => w.id === id) ?? WALLETS[4];

export const catOf = (id: string): CategoryDef =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[8];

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

export function inferWalletFromCard(label: string): WalletId {
  const low = label.toLowerCase();
  if (/(rakyat|b\.?\s*rakyat|bkrm)/.test(low)) return "rakyat";
  if (/(islam|b\.?\s*islam|bimb)/.test(low)) return "islam";
  if (/(tng|touch\s*n\s*go|touch\s*&\s*go|ewallet|rfid)/.test(low)) return "tng";
  if (/(mae|maybank|m2u)/.test(low)) return "mae";
  if (/(cash|tunai)/.test(low)) return "cash";
  return "mae";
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

export function parseExpenseText(raw: string, fallbackNow = nowMY()): TransactionInput | null {
  const cleaned = stripPii(raw).slice(0, 500);
  if (!cleaned) return null;

  const amtMatch =
    cleaned.match(/(?:rm|myr)\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/i) ??
    cleaned.match(/(\d{1,6}(?:\.\d{1,2})?)\s*(?:rm|myr|ringgit)/i) ??
    cleaned.match(/\b(\d{1,5}(?:\.\d{1,2})?)\b/);

  const amount_sen = amtMatch ? parseRmToSen(amtMatch[1]) : 0;
  if (amount_sen <= 0 || amount_sen > MAX_AMOUNT_SEN) return null;

  const wallet = inferWalletFromCard(cleaned);
  const category = inferCategory(cleaned);

  let merchant = cleaned
    .replace(/(?:rm|myr)\s*\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?/gi, " ")
    .replace(/\d{1,6}(?:\.\d{1,2})?\s*(?:rm|myr|ringgit)/gi, " ")
    .replace(/\b\d+(?:\.\d{1,2})?\b/g, " ")
    .replace(/\b(pakai|guna|using|via|with|from|bank\s*rakyat|bank\s*islam|bimb|bkrm|maybank|mae|tng|ewallet|touch\s*n\s*go|cash|tunai|rm|myr|log|spent|bayar|beli|isi|topup|top\s*up|add|record|at|di|ke|for|on|my|i|just|paid|bought)\b/gi, " ")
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
    wallet,
    category,
    merchant,
    note: "",
    source: "text_ai",
  };
}

export function validateTransactionInput(
  raw: any,
  defaultSource: SourceId = "manual"
): { ok: true; data: TransactionInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid transaction body" };
  const amount_sen = Number(raw.amount_sen);
  if (!Number.isInteger(amount_sen) || amount_sen <= 0 || amount_sen > MAX_AMOUNT_SEN) {
    return { ok: false, error: "Amount must be a positive number in sen (max RM 1,000,000)" };
  }
  const tx_date = raw.tx_date;
  if (!isDate(tx_date)) return { ok: false, error: "Invalid date (expected YYYY-MM-DD)" };
  const tx_time = raw.tx_time;
  if (!isTime(tx_time)) return { ok: false, error: "Invalid time (expected HH:MM)" };
  if (!WALLET_IDS.includes(raw.wallet)) return { ok: false, error: "Invalid wallet" };
  if (!CATEGORY_IDS.includes(raw.category)) return { ok: false, error: "Invalid category" };

  const merchant = typeof raw.merchant === "string" ? raw.merchant.trim().slice(0, 120) : "";
  if (!merchant) return { ok: false, error: "Merchant is required" };
  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 500) : "";
  const source: SourceId = SOURCE_IDS.includes(raw.source) ? raw.source : defaultSource;
  const id = typeof raw.id === "string" && raw.id.trim().length > 0 && raw.id.length <= 64 ? raw.id.trim() : undefined;

  return {
    ok: true,
    data: { id, tx_date, tx_time, amount_sen, wallet: raw.wallet, category: raw.category, merchant, note, source },
  };
}

export function safeCsvCell(value: unknown): string {
  let s = String(value ?? "");
  // Prevent CSV formula injection in Excel / Google Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function transactionsToCsv(list: Transaction[]): string {
  const header = ["Date", "Time", "Merchant", "Category", "Wallet", "Amount_RM", "Source", "Note", "Audit_ID"];
  const rows = list.map((t) =>
    [
      t.tx_date,
      t.tx_time,
      t.merchant,
      catOf(t.category).name,
      walletOf(t.wallet).name,
      (t.amount_sen / 100).toFixed(2),
      SOURCE_LABELS[t.source] ?? t.source,
      t.note,
      t.audit_id,
    ]
      .map(safeCsvCell)
      .join(",")
  );
  return [header.join(","), ...rows].join("\n");
}
