import { randomHex, sha256Hex, timingSafeEqual } from "./crypto.ts";
import type { Env } from "./index.ts";

export type TokenScope = "webhook_write" | "mcp_read" | "mcp_readwrite";
export const VALID_SCOPES: readonly TokenScope[] = ["webhook_write", "mcp_read", "mcp_readwrite"];

const WINDOW_IP = 15 * 60_000;
const MAX_IP = 5;
const WINDOW_ALL = 60 * 60_000;
const MAX_ALL = 50;
const LIFETIME = 180 * 86_400_000;
const WEBHOOK_WINDOW = 15 * 60_000;
const WEBHOOK_MAX_IP = 60;

const all = async (env: Env, sql: string, ...args: unknown[]) =>
  (await env.DB.prepare(sql).bind(...args).all<any>()).results;
const run = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();

export const sessionCookie = (value: string, maxAgeSeconds: number) =>
  `dl_session=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Strict`;

const extractSessionId = (request: Request) =>
  request.headers.get("cookie")?.match(/(?:^|;\s*)dl_session=([0-9a-f]{64})/)?.[1];

// Group IPv6 /64 prefixes so rotating interface IDs cannot bypass rate limits.
export function networkKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups
    .slice(0, 4)
    .map((g) => parseInt(g || "0", 16).toString(16))
    .join(":");
}

export async function createSession(env: Env): Promise<string> {
  if (!env.APP_TOKEN) throw new Error("APP_TOKEN is not configured");
  const id = randomHex(32);
  const now = Date.now();
  await run(env, "DELETE FROM sessions WHERE expires_at < ?", now);
  await run(
    env,
    "INSERT INTO sessions (id_hash, token_hash, expires_at) VALUES (?, ?, ?)",
    await sha256Hex(id),
    await sha256Hex(env.APP_TOKEN),
    now + LIFETIME
  );
  return sessionCookie(id, Math.floor(LIFETIME / 1000));
}

export async function login(
  env: Env,
  address: string,
  token: unknown
): Promise<{ status: number; cookie?: string }> {
  const ip = networkKey(address);
  const now = Date.now();
  await run(env, "DELETE FROM login_attempts WHERE at < ?", now - WINDOW_ALL);
  const counts = async () =>
    (
      await all(
        env,
        "SELECT COUNT(*) AS everyone, COALESCE(SUM(ip = ? AND at >= ?), 0) AS here FROM login_attempts",
        ip,
        now - WINDOW_IP
      )
    )[0];

  const before = await counts();
  if (before.here >= MAX_IP || before.everyone >= MAX_ALL) return { status: 429 };

  await run(env, "INSERT INTO login_attempts (ip, at) VALUES (?, ?)", ip, now);
  const after = await counts();
  if (after.here > MAX_IP || after.everyone > MAX_ALL) return { status: 429 };

  if (!env.APP_TOKEN || typeof token !== "string") return { status: 401 };
  const ok = timingSafeEqual(await sha256Hex(token), await sha256Hex(env.APP_TOKEN));
  if (!ok) return { status: 401 };

  await run(env, "DELETE FROM login_attempts WHERE ip = ?", ip);
  return { status: 200, cookie: await createSession(env) };
}

export async function loggedIn(env: Env, request: Request): Promise<boolean> {
  const id = extractSessionId(request);
  if (!id || !env.APP_TOKEN) return false;
  const rows = await all(
    env,
    "SELECT 1 FROM sessions WHERE id_hash = ? AND token_hash = ? AND expires_at > ?",
    await sha256Hex(id),
    await sha256Hex(env.APP_TOKEN),
    Date.now()
  );
  return rows.length === 1;
}

export async function logout(env: Env, request: Request): Promise<string> {
  const id = extractSessionId(request);
  if (id) await run(env, "DELETE FROM sessions WHERE id_hash = ?", await sha256Hex(id));
  return sessionCookie("", 0);
}

// Separate per-IP rate limiter for webhook calls (in-memory sliding window per isolate + lightweight guard).
const webhookBuckets = new Map<string, number[]>();
export function checkWebhookRateLimit(address: string): boolean {
  const key = networkKey(address);
  const now = Date.now();
  const list = (webhookBuckets.get(key) ?? []).filter((t) => now - t < WEBHOOK_WINDOW);
  if (list.length >= WEBHOOK_MAX_IP) {
    webhookBuckets.set(key, list);
    return false;
  }
  list.push(now);
  webhookBuckets.set(key, list);
  return true;
}

export async function createApiToken(
  env: Env,
  label: string,
  scope: TokenScope
): Promise<{ id: string; label: string; scope: TokenScope; prefix: string; token: string; created_at: number }> {
  const cleanLabel = label.trim().slice(0, 60) || "Token";
  const prefixTag = scope === "webhook_write" ? "dl_wh_" : "dl_mcp_";
  const token = prefixTag + randomHex(24);
  const id = "tok_" + randomHex(8);
  const prefix = token.slice(0, prefixTag.length + 6);
  const created_at = Date.now();
  await run(
    env,
    "INSERT INTO api_tokens (id, label, scope, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    cleanLabel,
    scope,
    prefix,
    await sha256Hex(token),
    created_at
  );
  return { id, label: cleanLabel, scope, prefix, token, created_at };
}

export async function listApiTokens(env: Env) {
  return all(
    env,
    "SELECT id, label, scope, prefix, created_at, last_used_at, revoked_at FROM api_tokens ORDER BY created_at DESC"
  );
}

export async function revokeApiToken(env: Env, id: string): Promise<boolean> {
  const res = await run(
    env,
    "UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
    Date.now(),
    id
  );
  return (res.meta?.changes ?? 0) > 0;
}

export function extractBearerOrWebhookToken(request: Request): string | null {
  const xTok = request.headers.get("x-webhook-token")?.trim();
  if (xTok) return xTok;
  const auth = request.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  return null;
}

export async function verifyApiToken(
  env: Env,
  request: Request,
  allowedScopes: readonly TokenScope[]
): Promise<{ id: string; label: string; scope: TokenScope } | null> {
  const raw = extractBearerOrWebhookToken(request);
  if (!raw || raw.length < 16 || raw.length > 160) return null;
  const hash = await sha256Hex(raw);
  const rows = await all(
    env,
    "SELECT id, label, scope, token_hash FROM api_tokens WHERE token_hash = ? AND revoked_at IS NULL",
    hash
  );
  const row = rows[0];
  if (!row || !timingSafeEqual(row.token_hash, hash)) return null;
  if (!allowedScopes.includes(row.scope as TokenScope)) return null;
  await run(env, "UPDATE api_tokens SET last_used_at = ? WHERE id = ?", Date.now(), row.id);
  return { id: row.id, label: row.label, scope: row.scope as TokenScope };
}
