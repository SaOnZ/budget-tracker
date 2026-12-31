import {
  CATEGORY_IDS,
  FALLBACK_MYR_RATES,
  INCOME_CATEGORY_IDS,
  MAX_AMOUNT_SEN,
  TX_TYPES,
  WALLETS,
  inferCategory,
  inferIncomeCategory,
  inferWalletFromCard,
  isDate,
  isTime,
  nowMY,
  parseCurrencyAmountToMyrSen,
  parseExpenseText,
  parseRmToSen,
  rm,
  stripPii,
  type AnyCategoryId,
  type SavingsGoal,
  type SourceId,
  type Transaction,
  type TransactionInput,
  type TxType,
  type WalletDef,
  type WalletId,
} from "../src/core.ts";
import type { Env } from "./index.ts";

function buildWalletHints(wallets: WalletDef[]): { enumStr: string; hints: string } {
  const enumStr = wallets.map((w) => `"${w.id}"`).join(" | ");
  const lines = wallets.map((w) => {
    const extra =
      w.id === "mae"
        ? " / Maybank / DuitNow from MAE"
        : w.id === "tng"
        ? " / Touch 'n Go / RFID"
        : w.id === "rhb"
        ? " / RHB"
        : w.id === "islam"
        ? " / BIMB / GO"
        : w.id === "cash"
        ? " / Tunai"
        : "";
    return `- ${w.name} (${w.kind}${extra}) -> "${w.id}"`;
  });
  return { enumStr, hints: lines.join("\n") };
}

function buildExtractPrompt(wallets: WalletDef[], txType: TxType = "expense"): string {
  const { enumStr, hints } = buildWalletHints(wallets);
  const catOptions =
    txType === "income"
      ? INCOME_CATEGORY_IDS.map((c) => `"${c}"`).join(" | ")
      : txType === "transfer"
      ? `"transfer"`
      : txType === "savings"
      ? `"savings"`
      : CATEGORY_IDS.map((c) => `"${c}"`).join(" | ");
  return `You extract a single financial transaction for a Malaysian personal money tracker (currency MYR / RM).
Default tx_type: "${txType}".
If the input text is an advertisement, loan offer, insurance promo, survey, OTP/TAC prompt, or NOT an actual completed transaction, return JSON ONLY: {"not_a_transaction": true, "reason": "short reason"}.
Never invent account numbers or personal info. Reply with JSON ONLY:
{
  "not_a_transaction": false,
  "tx_type": "expense" | "income" | "transfer" | "savings",
  "amount_rm": number,
  "currency": string,
  "original_amount": number | null,
  "merchant": string,
  "wallet": ${enumStr},
  "to_wallet": null | ${enumStr},
  "category": ${catOptions},
  "tx_date": "YYYY-MM-DD",
  "tx_time": "HH:MM",
  "note": string
}
Wallet hints:
${hints}
If wallet is unclear, default to "${wallets[0]?.id ?? "rhb"}". If date/time is missing, use the provided current Malaysia date/time. Keep note short (max 80 chars, no account numbers).`;
}

function buildChatPrompt(wallets: WalletDef[], goals: SavingsGoal[]): string {
  const { enumStr } = buildWalletHints(wallets);
  const goalEnum = goals.length ? goals.map((g) => `"${g.id}" (${g.name})`).join(", ") : "none";
  return `You are DuitLog, a helpful Malaysian personal money-flow assistant.
You receive a JSON summary of the user's monthly Cash Flow (Income, Expenses, Transfers, Savings, Savings Rate %), Wallet Balances, Net Worth, and Savings Goals (MYR / RM). Never ask for or repeat bank account numbers or passwords.
Reply with JSON ONLY:
{
  "reply": string,
  "proposal": null | {
    "tx_type": "expense" | "income" | "transfer" | "savings",
    "amount_rm": number,
    "merchant": string,
    "wallet": ${enumStr},
    "to_wallet": null | ${enumStr},
    "goal_id": null | string,
    "category": "food" | "groceries" | "transport" | "bills" | "shopping" | "health" | "entertainment" | "transfers" | "other" | "salary" | "freelance" | "dividend" | "cashback" | "reimburse" | "gift" | "transfer" | "savings",
    "tx_date": "YYYY-MM-DD",
    "tx_time": "HH:MM",
    "note": string
  }
}
Available savings goals: ${goalEnum}.
Set "proposal" ONLY when the user explicitly asks to log/add/record/transfer/save money with an amount. Otherwise keep "proposal": null. Be concise, friendly, and accurate with exact RM numbers from the summary.`;
}

function parseJsonLoose(raw: string): any {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

function normalizeAiDraft(
  raw: any,
  defaultSource: SourceId,
  wallets: WalletDef[],
  fallbackNow = nowMY(),
  forcedType?: TxType,
  fxRates: Record<string, number> = FALLBACK_MYR_RATES
): TransactionInput | null {
  if (!raw || typeof raw !== "object") return null;
  const tx_type: TxType = forcedType ?? (TX_TYPES.includes(raw.tx_type) ? raw.tx_type : "expense");

  let amount_sen =
    typeof raw.amount_sen === "number"
      ? Math.round(raw.amount_sen)
      : parseRmToSen(raw.amount_rm ?? raw.amount);
  let fxNote = "";
  const currency = typeof raw.currency === "string" ? raw.currency.toUpperCase().trim() : "MYR";
  if (currency !== "MYR" && raw.original_amount && Number.isFinite(Number(raw.original_amount))) {
    const orig = Number(raw.original_amount);
    const rate = fxRates[currency] ?? FALLBACK_MYR_RATES[currency];
    if (orig > 0 && rate && (amount_sen <= 0 || Math.abs(amount_sen - Math.round(orig * 100)) <= 1)) {
      amount_sen = Math.max(1, Math.round(orig * rate * 100));
    }
    fxNote = `Orig: ${currency} ${orig.toFixed(2)}`;
  }

  if (!Number.isInteger(amount_sen) || amount_sen <= 0 || amount_sen > MAX_AMOUNT_SEN) return null;

  const merchant =
    typeof raw.merchant === "string" && raw.merchant.trim()
      ? stripPii(raw.merchant.trim()).slice(0, 120)
      : "";
  if (!merchant) return null;

  const validIds = wallets.map((w) => w.id);
  const wallet: WalletId = validIds.includes(raw.wallet)
    ? raw.wallet
    : inferWalletFromCard(String(raw.wallet ?? ""), wallets);

  let to_wallet: WalletId | null = null;
  if (tx_type === "transfer") {
    const candidate = validIds.includes(raw.to_wallet)
      ? raw.to_wallet
      : wallets.find((w) => w.id !== wallet)?.id ?? null;
    if (candidate && candidate !== wallet) to_wallet = candidate;
  }

  const goal_id: string | null =
    tx_type === "savings" && typeof raw.goal_id === "string" && raw.goal_id.trim()
      ? raw.goal_id.trim().slice(0, 64)
      : null;

  let category: AnyCategoryId;
  if (tx_type === "transfer") category = "transfer";
  else if (tx_type === "savings") category = "savings";
  else if (tx_type === "income") {
    category = INCOME_CATEGORY_IDS.includes(raw.category)
      ? raw.category
      : inferIncomeCategory(merchant + " " + String(raw.note ?? ""));
  } else {
    category = CATEGORY_IDS.includes(raw.category)
      ? raw.category
      : inferCategory(merchant + " " + String(raw.note ?? ""));
  }

  const tx_date = isDate(raw.tx_date) ? raw.tx_date : fallbackNow.date;
  const tx_time = isTime(raw.tx_time) ? raw.tx_time : fallbackNow.time;
  const rawNote = typeof raw.note === "string" ? stripPii(raw.note.trim()).slice(0, 260) : "";
  const note = fxNote && !rawNote.includes(fxNote) ? [rawNote, fxNote].filter(Boolean).join(" • ") : rawNote;

  return {
    tx_type,
    tx_date,
    tx_time,
    amount_sen,
    wallet,
    to_wallet,
    goal_id,
    category,
    merchant,
    note,
    source: defaultSource,
  };
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const m = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  return { mimeType: m[1] === "image/jpg" ? "image/jpeg" : m[1], data: m[2] };
}

async function callGemini(env: Env, systemPrompt: string, userText: string, image?: string): Promise<string> {
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not set");
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const parts: any[] = [{ text: userText }];
  if (image) {
    const parsed = parseDataUrl(image);
    if (!parsed) throw new Error("Invalid image data URL");
    parts.push({ inline_data: { mime_type: parsed.mimeType, data: parsed.data } });
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: 1000 },
      }),
      signal: AbortSignal.timeout(25_000),
    }
  );
  if (!res.ok) throw new Error(`Gemini ${res.status}`);
  const data: any = await res.json();
  const out = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof out !== "string" || !out.trim()) throw new Error("Gemini empty response");
  return out;
}

async function callGroq(env: Env, systemPrompt: string, userText: string, image?: string): Promise<string> {
  if (!env.GROQ_API_KEY) throw new Error("GROQ_API_KEY not set");
  const content: any[] = [{ type: "text", text: userText }];
  if (image) content.push({ type: "image_url", image_url: { url: image } });
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.GROQ_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: env.GROQ_MODEL || "qwen/qwen3.8-27b",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 1000,
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`Groq ${res.status}`);
  const data: any = await res.json();
  const out = data?.choices?.[0]?.message?.content;
  if (typeof out !== "string" || !out.trim()) throw new Error("Groq empty response");
  return out;
}

async function callWorkersAi(env: Env, systemPrompt: string, userText: string, image?: string): Promise<string> {
  if (!env.AI) throw new Error("Workers AI binding unavailable");
  const content: any[] = [{ type: "text", text: userText }];
  if (image) content.push({ type: "image_url", image_url: { url: image } });
  const out: any = await env.AI.run(env.FALLBACK_MODEL || "@cf/google/gemma-4-26b-a4b-it", {
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content },
    ],
    response_format: { type: "json_object" },
    max_tokens: 1000,
  });
  const raw = out?.choices?.[0]?.message?.content ?? out?.response;
  if (!raw) throw new Error("Workers AI empty response");
  return typeof raw === "string" ? raw : JSON.stringify(raw);
}

export class NotATransactionError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "NotATransactionError";
  }
}

export async function extractExpense(
  env: Env,
  input: {
    image?: string;
    text?: string;
    source?: SourceId;
    tx_type?: TxType;
    wallets?: WalletDef[];
    fxRates?: Record<string, number>;
    fallbackNow?: { date: string; time: string; month: string };
  }
): Promise<{ draft: TransactionInput; provider: string }> {
  const wallets = input.wallets?.length ? input.wallets : WALLETS;
  const fxRates = input.fxRates ?? FALLBACK_MYR_RATES;
  const txType: TxType = input.tx_type ?? "expense";
  const extractPrompt = buildExtractPrompt(wallets, txType);
  const now = input.fallbackNow ?? nowMY();
  const safeText = input.text ? stripPii(input.text).slice(0, 1500) : "";
  const defaultSource: SourceId = input.source ?? (input.image ? "receipt_ai" : "text_ai");
  const prompt = `Current Malaysia date/time: ${now.date} ${now.time}.\n${safeText || "Extract the transaction from this receipt/DuitNow screenshot."}`;

  const providers: Array<[string, () => Promise<string>]> = [
    ["gemini", () => callGemini(env, extractPrompt, prompt, input.image)],
    ["groq", () => callGroq(env, extractPrompt, prompt, input.image)],
    ["workers-ai", () => callWorkersAi(env, extractPrompt, prompt, input.image)],
  ];

  for (const [name, fn] of providers) {
    try {
      const raw = await fn();
      const parsed = parseJsonLoose(raw);
      if (parsed?.not_a_transaction === true) {
        throw new NotATransactionError(String(parsed.reason ?? "AI flagged as non-transaction"));
      }
      const draft = normalizeAiDraft(parsed, defaultSource, wallets, now, input.tx_type, fxRates);
      if (draft) return { draft, provider: name };
    } catch (err) {
      if (err instanceof NotATransactionError) throw err;
      console.error(`AI provider ${name} failed:`, String(err));
    }
  }

  if (safeText) {
    const heuristic = parseExpenseText(safeText, now, wallets, fxRates, txType);
    if (heuristic) {
      heuristic.source = defaultSource;
      return { draft: heuristic, provider: "local-parser" };
    }
  }

  throw new Error("Could not extract transaction details from any AI provider");
}

function localBudgetReply(
  message: string,
  summary: {
    month: string;
    total_sen: number;
    income_sen?: number;
    savings_sen?: number;
    net_flow_sen?: number;
    savings_rate_pct?: number;
    spendable_sen?: number;
    savings_wealth_sen?: number;
    net_worth_sen?: number;
    budget_sen: number;
    by_wallet: Record<string, number>;
    by_category: Record<string, number>;
    tx_count: number;
  },
  recentTx: Transaction[],
  wallets: WalletDef[],
  goals: SavingsGoal[]
): { reply: string; proposal: TransactionInput | null } {
  const low = message.toLowerCase();

  // Propose transfer (e.g. "transfer RM 200 rhb to tng")
  if (/\b(transfer|reload|move|topup|top\s*up)\b/.test(low) && /\d/.test(low) && /\b(to|ke)\b/.test(low)) {
    const fx = parseCurrencyAmountToMyrSen(message);
    if (fx) {
      const parts = low.split(/\b(?:to|ke)\b/);
      const fromW = inferWalletFromCard(parts[0] ?? message, wallets);
      const toW = inferWalletFromCard(parts[1] ?? "", wallets);
      if (fromW !== toW) {
        const now = nowMY();
        return {
          reply: `Ready to record a neutral transfer of ${rm(fx.amount_sen)} from ${fromW.toUpperCase()} to ${toW.toUpperCase()}. Please confirm.`,
          proposal: {
            tx_type: "transfer",
            tx_date: now.date,
            tx_time: now.time,
            amount_sen: fx.amount_sen,
            wallet: fromW,
            to_wallet: toW,
            category: "transfer",
            merchant: `${fromW.toUpperCase()} → ${toW.toUpperCase()}`,
            note: "Transfer via AI",
            source: "ai_chat",
          },
        };
      }
    }
  }

  // Propose savings top-up (e.g. "save RM 500 to emergency fund")
  if (/\b(save|tabung|simpan)\b/.test(low) && /\d/.test(low)) {
    const fx = parseCurrencyAmountToMyrSen(message);
    if (fx) {
      const matchedGoal = goals.find((g) => low.includes(g.name.toLowerCase().split(" ")[0])) ?? goals[0];
      const fromW = inferWalletFromCard(message, wallets);
      const now = nowMY();
      return {
        reply: `Ready to move ${rm(fx.amount_sen)} from ${fromW.toUpperCase()} into ${matchedGoal ? matchedGoal.name : "Savings"}. Please confirm.`,
        proposal: {
          tx_type: "savings",
          tx_date: now.date,
          tx_time: now.time,
          amount_sen: fx.amount_sen,
          wallet: fromW,
          goal_id: matchedGoal?.id ?? null,
          category: "savings",
          merchant: matchedGoal?.name ?? "Savings",
          note: "Saved via AI",
          source: "ai_chat",
        },
      };
    }
  }

  // Propose income (e.g. "log RM 4500 salary into rhb")
  if (/\b(salary|gaji|income|dividend|received)\b/.test(low) && /\b(log|add|record|masuk)\b/.test(low) && /\d/.test(low)) {
    const parsed = parseExpenseText(message, nowMY(), wallets, FALLBACK_MYR_RATES, "income");
    if (parsed) {
      parsed.source = "ai_chat";
      return {
        reply: `I parsed income +${rm(parsed.amount_sen)} (${parsed.merchant}). Please confirm before saving.`,
        proposal: parsed,
      };
    }
  }

  // Propose expense
  if (/\b(log|add|spent|bayar|beli|record)\b/.test(low) && /\d/.test(low)) {
    const parsed = parseExpenseText(message, nowMY(), wallets);
    if (parsed) {
      parsed.source = "ai_chat";
      return {
        reply: `I parsed ${rm(parsed.amount_sen)} at ${parsed.merchant}. Please confirm before I save it.`,
        proposal: parsed,
      };
    }
  }

  if (/(net\s*worth|wealth|total\s*asset)/.test(low)) {
    return {
      reply: `Net worth: ${rm(summary.net_worth_sen ?? 0)} — Spendable ${rm(summary.spendable_sen ?? 0)} + Savings & Wealth ${rm(summary.savings_wealth_sen ?? 0)}.`,
      proposal: null,
    };
  }
  if (/(cash\s*flow|save|saved|saving|surplus|income|earn)/.test(low)) {
    return {
      reply: `${summary.month} Cash Flow: In +${rm(summary.income_sen ?? 0)}, Out −${rm(summary.total_sen)}, Moved to goals ${rm(summary.savings_sen ?? 0)}. Net: ${(summary.net_flow_sen ?? 0) >= 0 ? "+" : ""}${rm(summary.net_flow_sen ?? 0)} (${summary.savings_rate_pct ?? 0}% savings rate).`,
      proposal: null,
    };
  }
  if (/(food|drink|makan|kopi)/.test(low)) {
    const sen = summary.by_category.food ?? 0;
    const pct = summary.total_sen ? Math.round((sen / summary.total_sen) * 100) : 0;
    return {
      reply: `Food & Drinks in ${summary.month}: ${rm(sen)} (${pct}% of total spending).`,
      proposal: null,
    };
  }
  const hasWalletWord =
    /(wallet|bank|balance|mae|tng|rhb|islam|most|ewallet)/.test(low) ||
    wallets.some((w) => low.includes(w.short.toLowerCase()) || low.includes(w.name.toLowerCase()));
  if (hasWalletWord) {
    const lines = wallets
      .map((w) => `• ${w.name}: balance ${rm(w.balance_sen ?? 0)} (spent ${rm(summary.by_wallet[w.id] ?? 0)})`)
      .join("\n");
    return {
      reply: `Wallets (${summary.month}):\n${lines}`,
      proposal: null,
    };
  }
  const pct = summary.budget_sen > 0 ? Math.round((summary.total_sen / summary.budget_sen) * 100) : 0;
  const left = summary.budget_sen - summary.total_sen;
  const topCat = Object.entries(summary.by_category).sort((a, b) => b[1] - a[1])[0];
  return {
    reply: `${summary.month}: In +${rm(summary.income_sen ?? 0)}, Out ${rm(summary.total_sen)} of ${rm(summary.budget_sen)} (${pct}% used). ${left >= 0 ? `Budget left: ${rm(left)}.` : `Over budget by ${rm(Math.abs(left))}.`}${topCat && topCat[1] > 0 ? ` Top category: ${topCat[0]} (${rm(topCat[1])}).` : ""}${recentTx.length ? ` Latest: ${recentTx[0].merchant} (${rm(recentTx[0].amount_sen)}).` : ""}`,
    proposal: null,
  };
}

export async function chatWithBudget(
  env: Env,
  input: {
    message: string;
    summary: {
      month: string;
      total_sen: number;
      income_sen?: number;
      savings_sen?: number;
      net_flow_sen?: number;
      savings_rate_pct?: number;
      spendable_sen?: number;
      savings_wealth_sen?: number;
      net_worth_sen?: number;
      budget_sen: number;
      by_wallet: Record<string, number>;
      by_category: Record<string, number>;
      tx_count: number;
    };
    recentTx: Transaction[];
    wallets?: WalletDef[];
    goals?: SavingsGoal[];
  }
): Promise<{ reply: string; proposal: TransactionInput | null; provider: string }> {
  const wallets = input.wallets?.length ? input.wallets : WALLETS;
  const goals = input.goals ?? [];
  const chatPrompt = buildChatPrompt(wallets, goals);
  const safeMsg = stripPii(input.message).slice(0, 1000);
  const now = nowMY();
  const compactRecent = input.recentTx.slice(0, 15).map((t) => ({
    date: t.tx_date,
    type: t.tx_type ?? "expense",
    merchant: stripPii(t.merchant),
    wallet: t.wallet,
    to_wallet: t.to_wallet,
    category: t.category,
    amount_rm: Number((t.amount_sen / 100).toFixed(2)),
  }));
  const payload = JSON.stringify({
    today_my: `${now.date} ${now.time}`,
    summary: input.summary,
    wallets: wallets.map((w) => ({ id: w.id, name: w.name, balance_rm: Number(((w.balance_sen ?? 0) / 100).toFixed(2)) })),
    goals: goals.map((g) => ({ id: g.id, name: g.name, current_rm: Number((g.current_sen / 100).toFixed(2)), target_rm: Number((g.target_sen / 100).toFixed(2)) })),
    recent_transactions: compactRecent,
    user_message: safeMsg,
  });

  const providers: Array<[string, () => Promise<string>]> = [
    ["gemini", () => callGemini(env, chatPrompt, payload)],
    ["groq", () => callGroq(env, chatPrompt, payload)],
    ["workers-ai", () => callWorkersAi(env, chatPrompt, payload)],
  ];

  for (const [name, fn] of providers) {
    try {
      const raw = parseJsonLoose(await fn());
      if (typeof raw?.reply === "string" && raw.reply.trim()) {
        const proposal = raw.proposal ? normalizeAiDraft(raw.proposal, "ai_chat", wallets, now) : null;
        return { reply: raw.reply.trim().slice(0, 1500), proposal, provider: name };
      }
    } catch (err) {
      console.error(`Chat provider ${name} failed:`, String(err));
    }
  }

  return { ...localBudgetReply(safeMsg, input.summary, input.recentTx, wallets, goals), provider: "local-summary" };
}
