import type { Transaction, TransactionInput, WalletDef, WalletInput } from "./core.ts";

export interface InsightsData {
  month: string;
  total_sen: number;
  budget_sen: number;
  tx_count: number;
  days_left: number;
  by_wallet: Record<string, number>;
  by_category: Record<string, number>;
  daily: Record<string, number>;
  past_months: Array<{ month: string; total_sen: number }>;
}

export interface SettingsData {
  monthly_budget_sen: number;
  ai_confirm_write: boolean;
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
  deleteWallet: (id: string) =>
    req<{ ok: boolean }>(`/api/wallets/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listTx: (month: string) => req<Transaction[]>(`/api/transactions?month=${encodeURIComponent(month)}`),
  createTx: (tx: TransactionInput) => req<Transaction>("/api/transactions", { method: "POST", body: JSON.stringify(tx) }),
  updateTx: (id: string, tx: TransactionInput) =>
    req<Transaction>(`/api/transactions/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(tx) }),
  deleteTx: (id: string) => req<{ ok: boolean }>(`/api/transactions/${encodeURIComponent(id)}`, { method: "DELETE" }),

  insights: (month: string) => req<InsightsData>(`/api/insights?month=${encodeURIComponent(month)}`),
  getSettings: () => req<SettingsData>("/api/settings"),
  saveSettings: (patch: Partial<SettingsData>) =>
    req<SettingsData>("/api/settings", { method: "PUT", body: JSON.stringify(patch) }),

  listTokens: () => req<ApiTokenItem[]>("/api/tokens"),
  createToken: (label: string, scope: ApiTokenItem["scope"]) =>
    req<ApiTokenItem & { token: string }>("/api/tokens", { method: "POST", body: JSON.stringify({ label, scope }) }),
  revokeToken: (id: string) => req<{ ok: boolean }>(`/api/tokens/${encodeURIComponent(id)}`, { method: "DELETE" }),
  auditLogs: () => req<AuditItem[]>("/api/audit?limit=25"),

  aiExtract: (input: { image?: string; text?: string }) =>
    req<{ draft: TransactionInput; provider: string }>("/api/ai/extract", { method: "POST", body: JSON.stringify(input) }),
  aiChat: (message: string, month: string) =>
    req<{ reply: string; proposal: TransactionInput | null; provider: string }>("/api/ai/chat", {
      method: "POST",
      body: JSON.stringify({ message, month }),
    }),
};
