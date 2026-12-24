import {
  CATEGORY_IDS,
  MAX_AMOUNT_SEN,
  WALLETS,
  inferCategory,
  inferWalletFromCard,
  isDate,
  isTime,
  nowMY,
  parseExpenseText,
  parseRmToSen,
  rm,
  stripPii,
  type CategoryId,
  type SourceId,
  type Transaction,
  type TransactionInput,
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

function buildExtractPrompt(wallets: WalletDef[]): string {
  const { enumStr, hints } = buildWalletHints(wallets);
  return `You extract a single spending expense for a Malaysian personal budget tracker (currency MYR / RM).
Never invent account numbers or personal info. Reply with JSON ONLY:
{
  "amount_rm": number,
  "merchant": string,
  "wallet": ${enumStr},
  "category": "food" | "groceries" | "transport" | "bills" | "shopping" | "health" | "entertainment" | "transfers" | "other",
  "tx_date": "YYYY-MM-DD",
  "tx_time": "HH:MM",
  "note": string
}
Wallet hints:
${hints}
If wallet is unclear, default to "${wallets[0]?.id ?? "mae"}". If date/time is missing, use the provided current Malaysia date/time. Keep note short (max 80 chars, no account numbers).`;
}

function buildChatPrompt(wallets: WalletDef[]): string {
  const { enumStr } = buildWalletHints(wallets);
  return `You are DuitLog, a helpful Malaysian personal spending assistant.
You receive a JSON summary of the user's monthly spending (MYR / RM). Never ask for or repeat bank account numbers or passwords.
Reply with JSON ONLY:
{
  "reply": string,
  "proposal": null | {
    "amount_rm": number,
    "merchant": string,
    "wallet": ${enumStr},
    "category": "food" | "groceries" | "transport" | "bills" | "shopping" | "health" | "entertainment" | "transfers" | "other",
    "tx_date": "YYYY-MM-DD",
    "tx_time": "HH:MM",
    "note": string
  }
}
Set "proposal" ONLY when the user explicitly asks to log/add/record a new expense with an amount. Otherwise keep "proposal": null. Be concise, friendly, and accurate with exact RM numbers from the summary.`;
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
  fallbackNow = nowMY()
): TransactionInput | null {
  if (!raw || typeof raw !== "object") return null;
  const amount_sen =
    typeof raw.amount_sen === "number"
      ? Math.round(raw.amount_sen)
      : parseRmToSen(raw.amount_rm ?? raw.amount);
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
  const category: CategoryId = CATEGORY_IDS.includes(raw.category)
    ? raw.category
    : inferCategory(merchant + " " + String(raw.note ?? ""));
  const tx_date = isDate(raw.tx_date) ? raw.tx_date : fallbackNow.date;
  const tx_time = isTime(raw.tx_time) ? raw.tx_time : fallbackNow.time;
  const note = typeof raw.note === "string" ? stripPii(raw.note.trim()).slice(0, 300) : "";

  return { tx_date, tx_time, amount_sen, wallet, category, merchant, note, source: defaultSource };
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

export async function extractExpense(
  env: Env,
  input: {
    image?: string;
    text?: string;
    source?: SourceId;
    wallets?: WalletDef[];
    fallbackNow?: { date: string; time: string; month: string };
  }
): Promise<{ draft: TransactionInput; provider: string }> {
  const wallets = input.wallets?.length ? input.wallets : WALLETS;
  const extractPrompt = buildExtractPrompt(wallets);
  const now = input.fallbackNow ?? nowMY();
  const safeText = input.text ? stripPii(input.text).slice(0, 1500) : "";
  const defaultSource: SourceId = input.source ?? (input.image ? "receipt_ai" : "text_ai");
  const prompt = `Current Malaysia date/time: ${now.date} ${now.time}.\n${safeText || "Extract the expense from this receipt/DuitNow screenshot."}`;

  const providers: Array<[string, () => Promise<string>]> = [
    ["gemini", () => callGemini(env, extractPrompt, prompt, input.image)],
    ["groq", () => callGroq(env, extractPrompt, prompt, input.image)],
    ["workers-ai", () => callWorkersAi(env, extractPrompt, prompt, input.image)],
  ];

  for (const [name, fn] of providers) {
    try {
      const raw = await fn();
      const draft = normalizeAiDraft(parseJsonLoose(raw), defaultSource, wallets, now);
      if (draft) return { draft, provider: name };
    } catch (err) {
      console.error(`AI provider ${name} failed:`, String(err));
    }
  }

  if (safeText) {
    const heuristic = parseExpenseText(safeText, now, wallets);
    if (heuristic) {
      heuristic.source = defaultSource;
      return { draft: heuristic, provider: "local-parser" };
    }
  }

  throw new Error("Could not extract expense details from any AI provider");
}

function localBudgetReply(
  message: string,
  summary: {
    month: string;
    total_sen: number;
    budget_sen: number;
    by_wallet: Record<string, number>;
    by_category: Record<string, number>;
    tx_count: number;
  },
  recentTx: Transaction[],
  wallets: WalletDef[]
): { reply: string; proposal: TransactionInput | null } {
  const low = message.toLowerCase();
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
  if (/(food|drink|makan|kopi)/.test(low)) {
    const sen = summary.by_category.food ?? 0;
    const pct = summary.total_sen ? Math.round((sen / summary.total_sen) * 100) : 0;
    return {
      reply: `Food & Drinks in ${summary.month}: ${rm(sen)} (${pct}% of total spending).`,
      proposal: null,
    };
  }
  const hasWalletWord =
    /(wallet|bank|mae|tng|rhb|islam|most|ewallet)/.test(low) ||
    wallets.some((w) => low.includes(w.short.toLowerCase()) || low.includes(w.name.toLowerCase()));
  if (hasWalletWord) {
    const ranked = Object.entries(summary.by_wallet).sort((a, b) => b[1] - a[1]);
    const nameMap = Object.fromEntries(wallets.map((w) => [w.id, w.name]));
    const lines = ranked.map(([id, sen]) => `• ${nameMap[id] ?? id.toUpperCase()}: ${rm(sen)}`).join("\n");
    return {
      reply: `Wallet breakdown for ${summary.month}:\n${lines}`,
      proposal: null,
    };
  }
  const pct = summary.budget_sen > 0 ? Math.round((summary.total_sen / summary.budget_sen) * 100) : 0;
  const left = summary.budget_sen - summary.total_sen;
  const topCat = Object.entries(summary.by_category).sort((a, b) => b[1] - a[1])[0];
  return {
    reply: `${summary.month}: spent ${rm(summary.total_sen)} of ${rm(summary.budget_sen)} (${pct}% used, ${summary.tx_count} tx). ${left >= 0 ? `Remaining: ${rm(left)}.` : `Over budget by ${rm(Math.abs(left))}.`}${topCat && topCat[1] > 0 ? ` Top category: ${topCat[0]} (${rm(topCat[1])}).` : ""}${recentTx.length ? ` Latest: ${recentTx[0].merchant} (${rm(recentTx[0].amount_sen)}).` : ""}`,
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
      budget_sen: number;
      by_wallet: Record<string, number>;
      by_category: Record<string, number>;
      tx_count: number;
    };
    recentTx: Transaction[];
    wallets?: WalletDef[];
  }
): Promise<{ reply: string; proposal: TransactionInput | null; provider: string }> {
  const wallets = input.wallets?.length ? input.wallets : WALLETS;
  const chatPrompt = buildChatPrompt(wallets);
  const safeMsg = stripPii(input.message).slice(0, 1000);
  const now = nowMY();
  const compactRecent = input.recentTx.slice(0, 15).map((t) => ({
    date: t.tx_date,
    merchant: stripPii(t.merchant),
    wallet: t.wallet,
    category: t.category,
    amount_rm: Number((t.amount_sen / 100).toFixed(2)),
  }));
  const payload = JSON.stringify({
    today_my: `${now.date} ${now.time}`,
    summary: input.summary,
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

  return { ...localBudgetReply(safeMsg, input.summary, input.recentTx, wallets), provider: "local-summary" };
}
