import {
  CATEGORY_IDS,
  isMonth,
  nowMY,
  parseRmToSen,
  rm,
  validateTransactionInput,
  type WalletDef,
} from "../src/core.ts";
import { verifyApiToken } from "./auth.ts";
import type { Env } from "./index.ts";
import { getInsights, insertTransaction, listTransactions, listWallets } from "./store.ts";

function buildToolDefs(wallets: WalletDef[]) {
  const walletIds = wallets.map((w) => w.id);
  return [
    {
      name: "get_spending_summary",
      description: "Get monthly spending total, budget limit, wallet breakdown, and category breakdown (in MYR / sen).",
      inputSchema: {
        type: "object",
        properties: {
          month: { type: "string", description: "Month in YYYY-MM format (defaults to current Malaysia month)." },
        },
      },
    },
    {
      name: "list_transactions",
      description: "List decrypted spending transactions with optional filters.",
      inputSchema: {
        type: "object",
        properties: {
          month: { type: "string", description: "Month in YYYY-MM format." },
          wallet: { type: "string", enum: walletIds },
          category: { type: "string", enum: CATEGORY_IDS },
          limit: { type: "number", minimum: 1, maximum: 100 },
        },
      },
    },
    {
      name: "log_spending",
      description: "Record a new spending transaction. Requires mcp_readwrite scope. Pass dry_run=true to preview without saving.",
      inputSchema: {
        type: "object",
        required: ["amount_rm", "merchant", "wallet", "category"],
        properties: {
          amount_rm: { type: "number", description: "Amount in RM (e.g. 16.50)." },
          merchant: { type: "string", description: "Merchant or description." },
          wallet: { type: "string", enum: walletIds },
          category: { type: "string", enum: CATEGORY_IDS },
          tx_date: { type: "string", description: "YYYY-MM-DD (defaults to today in Malaysia)." },
          tx_time: { type: "string", description: "HH:MM (defaults to current Malaysia time)." },
          note: { type: "string" },
          dry_run: { type: "boolean", description: "Preview without writing to database." },
        },
      },
    },
  ];
}

const rpc = (id: unknown, result: unknown) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, result }), {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const rpcError = (id: unknown, code: number, message: string, status = 200) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export async function handleMcp(request: Request, env: Env, bodyText: string): Promise<Response> {
  const token = await verifyApiToken(env, request, ["mcp_read", "mcp_readwrite"]);
  if (!token) return rpcError(null, -32001, "Unauthorized MCP token", 401);

  let msg: any;
  try {
    msg = JSON.parse(bodyText);
  } catch {
    return rpcError(null, -32700, "Invalid JSON");
  }

  const { id, method, params } = msg ?? {};
  if (method === "notifications/initialized") {
    return new Response(null, { status: 204 });
  }
  if (method === "initialize") {
    return rpc(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "duitlog-mcp", version: "1.0.0" },
    });
  }
  if (method === "tools/list") {
    const wallets = await listWallets(env);
    const defs = buildToolDefs(wallets);
    const tools = token.scope === "mcp_readwrite" ? defs : defs.filter((t) => t.name !== "log_spending");
    return rpc(id, { tools });
  }
  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments ?? {};
    const now = nowMY();

    if (name === "get_spending_summary") {
      const month = isMonth(args.month) ? args.month : now.month;
      const summary = await getInsights(env, month);
      return rpc(id, {
        content: [{ type: "text", text: JSON.stringify({ ...summary, formatted_total: rm(summary.total_sen), formatted_budget: rm(summary.budget_sen) }, null, 2) }],
      });
    }

    if (name === "list_transactions") {
      const month = isMonth(args.month) ? args.month : now.month;
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const list = await listTransactions(env, { month, wallet: args.wallet, category: args.category, limit });
      const clean = list.map((t) => ({
        id: t.id,
        tx_date: t.tx_date,
        tx_time: t.tx_time,
        amount_rm: Number((t.amount_sen / 100).toFixed(2)),
        wallet: t.wallet,
        category: t.category,
        merchant: t.merchant,
        note: t.note,
        source: t.source,
      }));
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(clean, null, 2) }] });
    }

    if (name === "log_spending") {
      if (token.scope !== "mcp_readwrite") {
        return rpcError(id, -32003, "This MCP token is read-only (mcp_read).");
      }
      const wallets = await listWallets(env);
      const walletIds = wallets.map((w) => w.id);
      const validated = validateTransactionInput(
        {
          amount_sen: parseRmToSen(args.amount_rm),
          merchant: args.merchant,
          wallet: args.wallet,
          category: args.category,
          tx_date: args.tx_date ?? now.date,
          tx_time: args.tx_time ?? now.time,
          note: args.note ?? "",
          source: "mcp",
        },
        "mcp",
        walletIds
      );
      if (!validated.ok) {
        return rpc(id, { isError: true, content: [{ type: "text", text: validated.error }] });
      }
      if (args.dry_run) {
        return rpc(id, {
          content: [{ type: "text", text: JSON.stringify({ dry_run: true, preview: validated.data }, null, 2) }],
        });
      }
      const res = await insertTransaction(env, validated.data, { deduplicate: true });
      return rpc(id, {
        content: [{ type: "text", text: JSON.stringify({ ok: true, duplicate: res.duplicate, id: res.id }, null, 2) }],
      });
    }

    return rpcError(id, -32601, `Unknown tool: ${String(name)}`);
  }

  return rpcError(id, -32601, `Unknown method: ${String(method)}`);
}
