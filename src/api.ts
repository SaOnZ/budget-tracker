import type {
  CategoryBudgets,
  CategoryId,
  MerchantRule,
  RecurringBill,
  SavingsGoal,
  SavingsGoalInput,
  Transaction,
  TransactionInput,
  TxType,
  WalletDef,
  WalletId,
  WalletInput,
} from "./core.ts";

export interface CashFlowMonth {
  month: string;
  income_sen: number;
  expense_sen: number;
  savings_sen: number;
  net_flow_sen: number;
}

export interface InsightsData {
  month: string;
  total_sen: number;
  expense_sen: number;
  income_sen: number;
  savings_sen: number;
  transfer_sen: number;
  net_flow_sen: number;
  savings_rate_pct: number;
  spendable_sen: number;
  savings_wealth_sen: number;
  net_worth_sen: number;
  gross_sen: number;
  reimbursed_total_sen: number;
  budget_sen: number;
  upcoming_bills_sen: number;
  category_budgets: CategoryBudgets;
  tx_count: number;
  days_left: number;
  by_wallet: Record<string, number>;
  by_category: Record<string, number>;
  by_income_category: Record<string, number>;
  daily: Record<string, number>;
  past_months: Array<{ month: string; total_sen: number }>;
  cash_flow_months: CashFlowMonth[];
}

export interface SettingsData {
  monthly_budget_sen: number;
  ai_confirm_write: boolean;
  auto_log_income: boolean;
  auto_log_transfers: boolean;
}

export interface ApiTokenItem {
  id: string;
  label: string;
  scope: "webhook_write" | "mcp_read" | "mcp_readwrite";
  prefix: string;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
}

export interface PasskeyItem {
  id: string;
  label: string;
  created_at: number;
}

export interface AuditItem {
  id: string;
  action: string;
  source: string;
  tx_id: string | null;
  detail: string | null;
  created_at: number;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (init.body && !headers["content-type"]) headers["content-type"] = "application/json";
  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new ApiError(data?.error ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export const api = {
  authStatus: () => req<{ authenticated: boolean; hasPasskeys: boolean }>("/api/auth/status"),
  login: (token: string) => req<{ ok: boolean }>("/api/login", { method: "POST", body: JSON.stringify({ token }) }),
  logout: () => req<{ ok: boolean }>("/api/logout", { method: "POST" }),

  passkeyLoginOptions: () => req<{ challengeId: string; options: any }>("/api/passkeys/login/options", { method: "POST" }),
  passkeyLoginVerify: (challengeId: string, response: any) =>
    req<{ ok: boolean }>("/api/passkeys/login/verify", { method: "POST", body: JSON.stringify({ challengeId, response }) }),
  passkeyList: () => req<PasskeyItem[]>("/api/passkeys"),
  passkeyRegisterOptions: () => req<{ challengeId: string; options: any }>("/api/passkeys/register/options", { method: "POST" }),
  passkeyRegisterVerify: (challengeId: string, response: any, label: string) =>
    req<{ ok: boolean; id: string; label: string }>("/api/passkeys/register/verify", {
      method: "POST",
      body: JSON.stringify({ challengeId, response, label }),
    }),
  passkeyDelete: (id: string) => req<{ ok: boolean }>(`/api/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listWallets: () => req<WalletDef[]>("/api/wallets"),
  createWallet: (wallet: WalletInput) =>
    req<WalletDef>("/api/wallets", { method: "POST", body: JSON.stringify(wallet) }),
  reconcileWallet: (id: string, actual_balance_sen: number) =>
    req<WalletDef>(`/api/wallets/${encodeURIComponent(id)}/reconcile`, {
      method: "POST",
      body: JSON.stringify({ actual_balance_sen }),
    }),
  deleteWallet: (id: string) =>
    req<{ ok: boolean }>(`/api/wallets/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listGoals: () => req<SavingsGoal[]>("/api/goals"),
  createGoal: (goal: SavingsGoalInput) =>
    req<SavingsGoal>("/api/goals", { method: "POST", body: JSON.stringify(goal) }),
  updateGoal: (id: string, goal: SavingsGoalInput) =>
    req<SavingsGoal>(`/api/goals/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(goal) }),
  deleteGoal: (id: string) =>
    req<{ ok: boolean }>(`/api/goals/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listTx: (month: string, txType?: TxType) =>
    req<Transaction[]>(
      `/api/transactions?month=${encodeURIComponent(month)}${txType ? `&tx_type=${encodeURIComponent(txType)}` : ""}`
    ),
  createTx: (tx: TransactionInput) => req<Transaction>("/api/transactions", { method: "POST", body: JSON.stringify(tx) }),
  updateTx: (id: string, tx: TransactionInput) =>
    req<Transaction>(`/api/transactions/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(tx) }),
  deleteTx: (id: string) => req<{ ok: boolean }>(`/api/transactions/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listRules: () => req<MerchantRule[]>("/api/rules"),
  createRule: (input: { pattern: string; category: CategoryId; wallet?: WalletId | null }) =>
    req<MerchantRule>("/api/rules", { method: "POST", body: JSON.stringify(input) }),
  deleteRule: (id: string) =>
    req<{ ok: boolean }>(`/api/rules/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listCategoryBudgets: () => req<CategoryBudgets>("/api/category-budgets"),
  setCategoryBudget: (category: CategoryId, limit_sen: number) =>
    req<CategoryBudgets>("/api/category-budgets", { method: "PUT", body: JSON.stringify({ category, limit_sen }) }),

  listRecurring: () => req<RecurringBill[]>("/api/recurring"),
  createRecurring: (input: { name: string; amount_sen: number; wallet: WalletId; category: CategoryId; due_day: number }) =>
    req<RecurringBill>("/api/recurring", { method: "POST", body: JSON.stringify(input) }),
  payRecurring: (id: string, month: string) =>
    req<{ bill: RecurringBill; transaction: Transaction }>(`/api/recurring/${encodeURIComponent(id)}/pay`, {
      method: "POST",
      body: JSON.stringify({ month }),
    }),
  deleteRecurring: (id: string) =>
    req<{ ok: boolean }>(`/api/recurring/${encodeURIComponent(id)}`, { method: "DELETE" }),

  insights: (month: string) => req<InsightsData>(`/api/insights?month=${encodeURIComponent(month)}`),
  getSettings: () => req<SettingsData>("/api/settings"),
  saveSettings: (patch: Partial<SettingsData>) =>
    req<SettingsData>("/api/settings", { method: "PUT", body: JSON.stringify(patch) }),

  listTokens: () => req<ApiTokenItem[]>("/api/tokens"),
  createToken: (label: string, scope: ApiTokenItem["scope"]) =>
    req<ApiTokenItem & { token: string }>("/api/tokens", { method: "POST", body: JSON.stringify({ label, scope }) }),
  revokeToken: (id: string) => req<{ ok: boolean }>(`/api/tokens/${encodeURIComponent(id)}`, { method: "DELETE" }),
  auditLogs: () => req<AuditItem[]>("/api/audit?limit=25"),

  aiExtract: (input: { image?: string; text?: string; tx_type?: TxType }) =>
    req<{ draft: TransactionInput; provider: string }>("/api/ai/extract", { method: "POST", body: JSON.stringify(input) }),
  aiChat: (message: string, month: string) =>
    req<{ reply: string; proposal: TransactionInput | null; provider: string }>("/api/ai/chat", {
      method: "POST",
      body: JSON.stringify({ message, month }),
    }),
};
