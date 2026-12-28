import type { D1Database } from "@cloudflare/workers-types";
import {
  CATEGORY_IDS,
  MAX_AMOUNT_SEN,
  applyMerchantRules,
  inferCategory,
  inferWalletFromCard,
  isLikelySpendingNotification,
  isMonth,
  nowMY,
  parseExpenseText,
  parseRmToSen,
  resolveCategoryId,
  rm,
  stripPii,
  transactionsToCsv,
  validateTransactionInput,
  validateWalletInput,
  walletOf,
  type CategoryId,
  type TransactionInput,
  type WalletId,
} from "../src/core.ts";
import { chatWithBudget, extractExpense } from "./ai.ts";
import {
  VALID_SCOPES,
  checkWebhookRateLimit,
  createApiToken,
  createSession,
  listApiTokens,
  loggedIn,
  login,
  logout,
  revokeApiToken,
  verifyApiToken,
  type TokenScope,
} from "./auth.ts";
import { handleMcp } from "./mcp.ts";
import {
  deletePasskey,
  finishPasskeyLogin,
  finishPasskeyRegister,
  hasPasskeys,
  listPasskeys,
  startPasskeyLogin,
  startPasskeyRegister,
} from "./passkey.ts";
import {
  createRecurringBill,
  createWallet,
  deleteMerchantRule,
  deleteRecurringBill,
  deleteTransaction,
  deleteWallet,
  getAuditLogs,
  getInsights,
  getSettings,
  insertTransaction,
  listCategoryBudgets,
  listMerchantRules,
  listRecurringBills,
  listTransactions,
  listWallets,
  markRecurringBillPaid,
  saveSettings,
  setCategoryBudget,
  updateTransaction,
  upsertMerchantRule,
  writeAudit,
} from "./store.ts";

export type Env = {
  DB: D1Database;
  AI?: { run(model: string, input: unknown): Promise<unknown> };
  APP_TOKEN: string;
  DATA_ENCRYPTION_KEY: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  FALLBACK_MODEL?: string;
};

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
const bad = (error = "Invalid request") => json({ error }, 400);

async function readText(request: Request, limit: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > limit) return null;
  if (!request.body) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += chunk.length) > limit) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

function parseTimestampToMY(raw: unknown) {
  if (typeof raw === "string" || typeof raw === "number") {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) return nowMY(dt);
  }
  return nowMY();
}

async function handleWebhook(
  kind: string,
  request: Request,
  env: Env,
  ip: string
): Promise<Response> {
  if (!checkWebhookRateLimit(ip)) {
    return json({ error: "Too many webhook requests. Try again later." }, 429);
  }
  const token = await verifyApiToken(env, request, ["webhook_write"]);
  if (!token) return json({ error: "Invalid or missing write-only webhook token" }, 401);

  const limit = kind === "receipt" ? 3_000_000 : 64_000;
  const text = await readText(request, limit);
  if (text === null) return json({ error: "Payload too large" }, 413);
  let body: any;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    return bad("Invalid JSON");
  }
  if (!body || typeof body !== "object") return bad();

  if (kind === "quick-log") {
    const wallets = await listWallets(env);
    const amount_sen = parseRmToSen(body.amount ?? body.amount_rm);
    const merchant = typeof body.merchant === "string" ? body.merchant.trim().slice(0, 120) : "";
    const rawWallet = typeof body.wallet === "string" ? body.wallet.trim() : "";
    const wallet = wallets.some((w) => w.id === rawWallet)
      ? rawWallet
      : inferWalletFromCard(rawWallet, wallets);
    const category = resolveCategoryId(body.category, merchant);
    const my = parseTimestampToMY(body.timestamp);
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 300) : "Quick Log";

    const validated = validateTransactionInput(
      {
        amount_sen,
        reimbursed_sen: 0,
        merchant: merchant || "Quick Expense",
        wallet,
        category,
        tx_date: my.date,
        tx_time: my.time,
        note,
        source: "manual",
      },
      "manual",
      wallets.map((w) => w.id)
    );
    if (!validated.ok) return bad(validated.error);

    const saved = await insertTransaction(env, validated.data, { deduplicate: false });
    const wShort = walletOf(validated.data.wallet, wallets).short;
    return json({
      ok: true,
      id: saved.id,
      summary: `Logged ${rm(validated.data.amount_sen)} • ${validated.data.merchant} (${wShort})`,
    });
  }

  if (kind === "apple-pay") {
    const [wallets, rules] = await Promise.all([listWallets(env), listMerchantRules(env)]);
    const rawMerchant = typeof body.merchant === "string" ? body.merchant.trim().slice(0, 120) : "";
    const card = typeof body.card_or_pass === "string" ? body.card_or_pass.trim() : "";
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    const my = parseTimestampToMY(body.timestamp);

    let amount_sen = parseRmToSen(body.amount ?? body.amount_rm);
    let merchant = rawMerchant;
    let wallet = inferWalletFromCard(card, wallets);
    let category = inferCategory(merchant);

    if (amount_sen <= 0) {
      const combined = [rawMerchant, card, rawText].filter(Boolean).join(" ").trim();
      const parsed = combined ? parseExpenseText(combined, my, wallets) : null;
      if (parsed && parsed.amount_sen > 0) {
        amount_sen = parsed.amount_sen;
        if (!merchant) merchant = parsed.merchant;
        if (!card) wallet = parsed.wallet;
        category = inferCategory(`${merchant} ${combined}`);
      }
    }

    if (amount_sen <= 0) {
      const preview = stripPii(
        [body.amount ?? body.amount_rm, rawMerchant, card, rawText]
          .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
          .join(" | ")
      )
        .replace(/\s+/g, " ")
        .slice(0, 120);
      await writeAudit(env, "apple_pay_ignored", "apple_pay", null, preview || "Missing amount");
      return bad("Amount is required");
    }

    const validated = validateTransactionInput(
      {
        amount_sen,
        merchant: merchant || "Apple Pay Purchase",
        wallet,
        category,
        tx_date: my.date,
        tx_time: my.time,
        note: card ? `Card: ${card.slice(0, 40)}` : "Apple Pay",
        source: "apple_pay",
      },
      "apple_pay",
      wallets.map((w) => w.id)
    );
    if (!validated.ok) return bad(validated.error);
    const withRules = applyMerchantRules(validated.data, rules);
    const saved = await insertTransaction(env, withRules, { deduplicate: true });
    const wShort = walletOf(withRules.wallet, wallets).short;
    const resp: Record<string, unknown> = {
      ok: true,
      duplicate: saved.duplicate,
      saved: !saved.duplicate,
      id: saved.id,
    };
    if (!saved.duplicate) {
      resp.summary = `Logged ${rm(withRules.amount_sen)} • ${withRules.merchant} (${wShort})`;
    }
    return json(resp);
  }

  if (kind === "receipt") {
    const image =
      typeof body.image === "string" && body.image.startsWith("data:image/") ? body.image : undefined;
    const noteText = typeof body.text === "string" ? body.text : "";
    if (!image && !noteText.trim()) return bad("Provide an image data URL or text");
    const [wallets, rules] = await Promise.all([listWallets(env), listMerchantRules(env)]);
    try {
      const { draft, provider } = await extractExpense(env, {
        image,
        text: noteText,
        source: "duitnow_ai",
        wallets,
      });
      const withRules = applyMerchantRules(draft, rules);
      const saved = await insertTransaction(env, withRules, { deduplicate: true });
      const wShort = walletOf(withRules.wallet, wallets).short;
      return json({
        ok: true,
        duplicate: saved.duplicate,
        saved: !saved.duplicate,
        id: saved.id,
        provider,
        summary: saved.duplicate
          ? "Already logged (duplicate skipped)"
          : `Logged ${rm(withRules.amount_sen)} • ${withRules.merchant} (${wShort})`,
      });
    } catch (err) {
      console.error("Webhook receipt AI error:", String(err));
      return json({ error: "Could not extract receipt details", summary: "Could not read receipt" }, 502);
    }
  }

  if (kind === "notification") {
    const app = typeof body.app === "string" ? body.app.trim() : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const subtitle = typeof body.subtitle === "string" ? body.subtitle.trim() : "";
    const notifBody = typeof body.body === "string" ? body.body.trim() : "";
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    const parts = [app, title, subtitle, notifBody || rawText].filter(Boolean);
    const combined = parts.join("\n").trim();

    const check = isLikelySpendingNotification(combined);
    if (!check.ok) {
      const preview = stripPii(combined).replace(/\s+/g, " ").slice(0, 120);
      await writeAudit(env, "notif_ignored", "notification", null, `${check.reason}: ${preview}`);
      return json({ ok: true, ignored: true, saved: false, reason: check.reason });
    }

    const [wallets, rules] = await Promise.all([listWallets(env), listMerchantRules(env)]);
    const my = parseTimestampToMY(body.timestamp);
    let draft: TransactionInput | null = null;
    let provider = "local-parser";
    try {
      const extracted = await extractExpense(env, {
        text: combined,
        source: "notification",
        wallets,
        fallbackNow: my,
      });
      draft = extracted.draft;
      provider = extracted.provider;
    } catch {
      draft = parseExpenseText(combined, my, wallets);
      if (draft) draft.source = "notification";
    }

    if (!draft) {
      const preview = stripPii(combined).replace(/\s+/g, " ").slice(0, 120);
      await writeAudit(env, "notif_ignored", "notification", null, `Unparseable: ${preview}`);
      return json({ ok: true, ignored: true, saved: false, reason: "Could not parse spending amount" });
    }

    // Use the exact notification delivery timestamp when supplied for accurate deduplication
    if (body.timestamp) {
      draft.tx_date = my.date;
      draft.tx_time = my.time;
    }

    // Ensure bank app name/bundle ID helps disambiguate the wallet
    if (!wallets.some((w) => w.id === draft!.wallet)) {
      draft.wallet = inferWalletFromCard(`${app} ${combined}`, wallets);
    }

    draft = applyMerchantRules(draft, rules);
    const saved = await insertTransaction(env, draft, { deduplicate: true });
    const wName = walletOf(draft.wallet, wallets).short;
    const resp: Record<string, unknown> = {
      ok: true,
      ignored: false,
      duplicate: saved.duplicate,
      saved: !saved.duplicate,
      id: saved.id,
      provider,
    };
    if (!saved.duplicate) {
      resp.summary = `Logged ${rm(draft.amount_sen)} • ${draft.merchant} (${wName})`;
    }
    return json(resp);
  }

  if (kind === "email") {
    const subject = typeof body.subject === "string" ? body.subject : "";
    const content = typeof body.body === "string" ? body.body : "";
    const combined = `${subject}\n${content}`.trim();
    if (!combined) return bad("Provide email subject or body");
    const [wallets, rules] = await Promise.all([listWallets(env), listMerchantRules(env)]);
    try {
      const { draft, provider } = await extractExpense(env, {
        text: combined,
        source: "email_sync",
        wallets,
      });
      const saved = await insertTransaction(env, applyMerchantRules(draft, rules), { deduplicate: true });
      return json({ ok: true, duplicate: saved.duplicate, id: saved.id, provider });
    } catch {
      const fallback = parseExpenseText(combined, parseTimestampToMY(body.timestamp), wallets);
      if (!fallback) return json({ error: "Could not parse bank alert email" }, 422);
      fallback.source = "email_sync";
      const saved = await insertTransaction(env, applyMerchantRules(fallback, rules), { deduplicate: true });
      return json({ ok: true, duplicate: saved.duplicate, id: saved.id, provider: "local-parser" });
    }
  }

  return json({ error: "Unknown webhook endpoint" }, 404);
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const method = request.method;

  // Remote MCP endpoint (token-authenticated JSON-RPC 2.0)
  if (url.pathname === "/mcp") {
    if (method !== "POST") return json({ error: "Method not allowed" }, 405);
    const bodyText = await readText(request, 64_000);
    if (bodyText === null) return json({ error: "Too large" }, 413);
    return handleMcp(request, env, bodyText);
  }

  const parts = url.pathname.split("/"); // ["", "api", resource, id, sub]
  const resource = parts[2] ?? "";
  const id = parts[3] ?? "";
  const sub = parts[4] ?? "";

  // Write-only webhooks use scoped API tokens, never browser cookies
  if (resource === "webhook" && method === "POST") {
    return handleWebhook(id, request, env, ip);
  }

  // CSRF check for cookie-authenticated mutations
  const origin = request.headers.get("origin");
  if (method !== "GET" && origin && origin !== url.origin) {
    return json({ error: "Forbidden" }, 403);
  }

  // Public auth status endpoint
  if (resource === "auth" && id === "status" && method === "GET") {
    const [authenticated, passkeys] = await Promise.all([loggedIn(env, request), hasPasskeys(env)]);
    return json({ authenticated, hasPasskeys: passkeys });
  }

  const isLogin = resource === "login" && method === "POST";
  const isPasskeyLogin = resource === "passkeys" && id === "login" && method === "POST";

  if (!isLogin && !isPasskeyLogin && !(await loggedIn(env, request))) {
    return json({ error: "Please log in" }, 401);
  }

  let body: any = {};
  if (method === "POST" || method === "PUT") {
    const limit = isLogin ? 1_000 : resource === "ai" ? 3_000_000 : 64_000;
    const text = await readText(request, limit);
    if (text === null) return json({ error: "Too large" }, 413);
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      return bad();
    }
    if (!body || typeof body !== "object") return bad();
  }

  if (isLogin) {
    const result = await login(env, ip, body.token);
    if (result.status === 429) return json({ error: "Too many wrong attempts. Try again later." }, 429);
    if (!result.cookie) return json({ error: "Wrong token" }, 401);
    return json({ ok: true }, 200, { "set-cookie": result.cookie });
  }

  if (isPasskeyLogin && sub === "options") {
    const opts = await startPasskeyLogin(env, request);
    if (!opts) return json({ error: "No passkeys registered" }, 404);
    return json(opts);
  }

  if (isPasskeyLogin && sub === "verify") {
    try {
      const res = await finishPasskeyLogin(env, request, String(body.challengeId ?? ""), body.response);
      if (!res.ok) return json({ error: res.error }, 401);
      return json({ ok: true }, 200, { "set-cookie": await createSession(env) });
    } catch {
      return json({ error: "Passkey authentication failed" }, 401);
    }
  }

  // Authenticated routes
  if (resource === "logout" && method === "POST") {
    return json({ ok: true }, 200, { "set-cookie": await logout(env, request) });
  }

  if (resource === "passkeys") {
    if (method === "GET" && !id) return json(await listPasskeys(env));
    if (method === "POST" && id === "register" && sub === "options") {
      return json(await startPasskeyRegister(env, request));
    }
    if (method === "POST" && id === "register" && sub === "verify") {
      try {
        const res = await finishPasskeyRegister(
          env,
          request,
          String(body.challengeId ?? ""),
          body.response,
          String(body.label ?? "")
        );
        if (!res.ok) return bad(res.error);
        return json(res, 201);
      } catch (err) {
        return bad(`Passkey registration failed: ${String(err)}`);
      }
    }
    if (method === "DELETE" && id) {
      const ok = await deletePasskey(env, id);
      return ok ? json({ ok: true }) : json({ error: "Not found" }, 404);
    }
  }

  if (resource === "rules") {
    if (method === "GET" && !id) return json(await listMerchantRules(env));
    if (method === "POST" && !id) {
      const pattern = typeof body.pattern === "string" ? body.pattern.trim() : "";
      if (pattern.length < 2) return bad("Merchant pattern must be at least 2 characters");
      if (!CATEGORY_IDS.includes(body.category)) return bad("Invalid category");
      const wallets = await listWallets(env);
      const wallet: WalletId | null =
        typeof body.wallet === "string" && wallets.some((w) => w.id === body.wallet) ? body.wallet : null;
      return json(await upsertMerchantRule(env, { pattern, category: body.category as CategoryId, wallet }), 201);
    }
    if (method === "DELETE" && id) {
      return (await deleteMerchantRule(env, id)) ? json({ ok: true }) : json({ error: "Rule not found" }, 404);
    }
  }

  if (resource === "category-budgets") {
    if (method === "GET") return json(await listCategoryBudgets(env));
    if (method === "PUT") {
      if (!CATEGORY_IDS.includes(body.category)) return bad("Invalid category");
      const limitSen = Number(body.limit_sen);
      if (!Number.isInteger(limitSen) || (limitSen !== 0 && (limitSen < 1000 || limitSen > MAX_AMOUNT_SEN))) {
        return bad("Limit must be 0 (clear) or between RM 10 and RM 1,000,000");
      }
      return json(await setCategoryBudget(env, body.category as CategoryId, limitSen));
    }
  }

  if (resource === "recurring") {
    if (method === "GET" && !id) return json(await listRecurringBills(env));
    if (method === "POST" && !id) {
      const wallets = await listWallets(env);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const amount_sen = Number(body.amount_sen);
      const due_day = Number(body.due_day);
      if (!name) return bad("Bill name is required");
      if (!Number.isInteger(amount_sen) || amount_sen <= 0 || amount_sen > MAX_AMOUNT_SEN) return bad("Invalid amount");
      if (!Number.isInteger(due_day) || due_day < 1 || due_day > 31) return bad("Due day must be 1–31");
      if (!wallets.some((w) => w.id === body.wallet)) return bad("Invalid wallet");
      if (!CATEGORY_IDS.includes(body.category)) return bad("Invalid category");
      return json(
        await createRecurringBill(env, { name, amount_sen, wallet: body.wallet, category: body.category, due_day }),
        201
      );
    }
    if (method === "POST" && id && sub === "pay") {
      const month = isMonth(body.month) ? body.month : nowMY().month;
      const res = await markRecurringBillPaid(env, id, month);
      return res ? json(res) : json({ error: "Bill not found" }, 404);
    }
    if (method === "DELETE" && id) {
      return (await deleteRecurringBill(env, id)) ? json({ ok: true }) : json({ error: "Bill not found" }, 404);
    }
  }

  if (resource === "wallets") {
    if (method === "GET" && !id) return json(await listWallets(env));
    if (method === "POST" && !id) {
      const validated = validateWalletInput(body);
      if (!validated.ok) return bad(validated.error);
      return json(await createWallet(env, validated.data), 201);
    }
    if (method === "DELETE" && id) {
      const res = await deleteWallet(env, id);
      if (!res.ok) return json({ error: res.error }, res.status);
      return json({ ok: true });
    }
  }

  if (resource === "transactions") {
    if (method === "GET" && !id) {
      const monthParam = url.searchParams.get("month");
      const month = monthParam && isMonth(monthParam) ? monthParam : undefined;
      const wallet = url.searchParams.get("wallet") ?? undefined;
      const category = url.searchParams.get("category") ?? undefined;
      return json(await listTransactions(env, { month, wallet, category }));
    }
    if (method === "POST" && !id) {
      const wallets = await listWallets(env);
      const validated = validateTransactionInput(body, "manual", wallets.map((w) => w.id));
      if (!validated.ok) return bad(validated.error);
      const saved = await insertTransaction(env, validated.data);
      return json(saved.transaction, 201);
    }
    if (method === "PUT" && id) {
      const wallets = await listWallets(env);
      const validated = validateTransactionInput({ ...body, id }, "manual", wallets.map((w) => w.id));
      if (!validated.ok) return bad(validated.error);
      const updated = await updateTransaction(env, id, validated.data);
      return updated ? json(updated) : json({ error: "Transaction not found" }, 404);
    }
    if (method === "DELETE" && id) {
      const ok = await deleteTransaction(env, id);
      return ok ? json({ ok: true }) : json({ error: "Transaction not found" }, 404);
    }
  }

  if (resource === "insights" && method === "GET") {
    const monthParam = url.searchParams.get("month");
    const month = monthParam && isMonth(monthParam) ? monthParam : nowMY().month;
    return json(await getInsights(env, month));
  }

  if (resource === "settings") {
    if (method === "GET") return json(await getSettings(env));
    if (method === "PUT") {
      const patch: { monthly_budget_sen?: number; ai_confirm_write?: boolean } = {};
      if (body.monthly_budget_sen !== undefined) {
        const v = Number(body.monthly_budget_sen);
        if (!Number.isInteger(v) || v < 10_000 || v > 100_000_000) {
          return bad("Monthly budget must be between RM 100 and RM 1,000,000");
        }
        patch.monthly_budget_sen = v;
      }
      if (body.ai_confirm_write !== undefined) {
        if (typeof body.ai_confirm_write !== "boolean") return bad("ai_confirm_write must be boolean");
        patch.ai_confirm_write = body.ai_confirm_write;
      }
      return json(await saveSettings(env, patch));
    }
  }

  if (resource === "tokens") {
    if (method === "GET" && !id) return json(await listApiTokens(env));
    if (method === "POST" && !id) {
      const scope = body.scope as TokenScope;
      if (!VALID_SCOPES.includes(scope)) return bad("Invalid token scope");
      const label = typeof body.label === "string" ? body.label : "Token";
      return json(await createApiToken(env, label, scope), 201);
    }
    if (method === "DELETE" && id) {
      const ok = await revokeApiToken(env, id);
      return ok ? json({ ok: true }) : json({ error: "Token not found" }, 404);
    }
  }

  if (resource === "audit" && method === "GET") {
    return json(await getAuditLogs(env, Number(url.searchParams.get("limit")) || 50));
  }

  if (resource === "export" && method === "GET") {
    const format = url.searchParams.get("format") === "json" ? "json" : "csv";
    const monthParam = url.searchParams.get("month");
    const month = monthParam && isMonth(monthParam) ? monthParam : undefined;
    const [list, wallets] = await Promise.all([
      listTransactions(env, { month, limit: 2000 }),
      listWallets(env),
    ]);
    if (format === "json") {
      return new Response(JSON.stringify({ exported_at: new Date().toISOString(), transactions: list }, null, 2), {
        headers: {
          "content-type": "application/json",
          "content-disposition": `attachment; filename="duitlog-export.json"`,
          "cache-control": "no-store",
        },
      });
    }
    return new Response(transactionsToCsv(list, wallets), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="duitlog-${month ?? "all"}.csv"`,
        "cache-control": "no-store",
      },
    });
  }

  if (resource === "ai" && method === "POST") {
    if (id === "extract") {
      const image =
        typeof body.image === "string" && body.image.startsWith("data:image/") ? body.image : undefined;
      const text = typeof body.text === "string" ? body.text : "";
      if (!image && !text.trim()) return bad("Provide an image or description");
      const [wallets, rules] = await Promise.all([listWallets(env), listMerchantRules(env)]);
      try {
        const res = await extractExpense(env, {
          image,
          text,
          source: image ? "receipt_ai" : "text_ai",
          wallets,
        });
        return json({ ...res, draft: applyMerchantRules(res.draft, rules) });
      } catch (err) {
        console.error("AI extract failed:", String(err));
        return json({ error: "AI could not read this expense. Try manual entry." }, 502);
      }
    }
    if (id === "chat") {
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) return bad("Message is required");
      const month = isMonth(body.month) ? body.month : nowMY().month;
      const [summary, recentTx, wallets] = await Promise.all([
        getInsights(env, month),
        listTransactions(env, { month, limit: 20 }),
        listWallets(env),
      ]);
      const res = await chatWithBudget(env, { message, summary, recentTx, wallets });
      return json(res);
    }
  }

  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (err) {
      console.error("Unhandled worker error:", String(err));
      return json({ error: "Internal server error" }, 500);
    }
  },
};
