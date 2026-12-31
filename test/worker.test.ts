import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index.ts";

function createD1() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort()) {
    db.exec(readFileSync(`migrations/${file}`, "utf8"));
  }
  const prepare = (sql: string, args: any[] = []) => ({
    bind: (...a: any[]) => prepare(sql, a),
    run: async () => {
      const info = db.prepare(sql).run(...args);
      return { meta: { changes: Number(info.changes ?? 0) } };
    },
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return {
    raw: db,
    prepare,
    batch: async (list: any[]) => {
      for (const s of list) await s.run();
    },
  };
}

let env: any;
let dbRef: ReturnType<typeof createD1>;
let session: string;

const req = (
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
  cookie = session
) =>
  worker.fetch(
    new Request("https://budget.example.workers.dev" + path, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }),
    env
  );

const loginReq = (token: string, ip = "1.2.3.4") =>
  worker.fetch(
    new Request("https://budget.example.workers.dev/api/login", {
      method: "POST",
      headers: { "cf-connecting-ip": ip, "content-type": "application/json" },
      body: JSON.stringify({ token }),
    }),
    env
  );

beforeEach(async () => {
  dbRef = createD1();
  env = {
    APP_TOKEN: "master-test-token-123456",
    DATA_ENCRYPTION_KEY: "test-encryption-key-32-bytes-minimum!",
    DB: dbRef,
    GEMINI_API_KEY: "",
    GROQ_API_KEY: "",
  };
  const res = await loginReq(env.APP_TOKEN);
  session = res.headers.get("set-cookie")!.split(";")[0];
});

afterEach(() => vi.unstubAllGlobals());

describe("auth & perimeter security", () => {
  it("rejects unauthenticated access and token-as-cookie attempts", async () => {
    for (const c of ["", "dl_session=wrong", `dl_session=${env.APP_TOKEN}`]) {
      expect((await req("/api/transactions", "GET", undefined, {}, c)).status).toBe(401);
    }
  });

  it("sets hardened HttpOnly Secure SameSite=Strict cookie on login", async () => {
    const res = await loginReq(env.APP_TOKEN, "5.5.5.5");
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(
      /^dl_session=[0-9a-f]{64}; .*HttpOnly.*Secure.*SameSite=Strict/
    );
  });

  it("rate limits wrong logins per IP and per IPv6 /64 prefix", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await loginReq("wrong", `2001:db8:aa:bb::${i + 1}`)).status).toBe(401);
    }
    expect((await loginReq(env.APP_TOKEN, "2001:db8:aa:bb:1111:2222:3333:4444")).status).toBe(429);
    expect((await loginReq(env.APP_TOKEN, "2001:db8:aa:cc::1")).status).toBe(200);
  });

  it("blocks cross-origin mutations (CSRF)", async () => {
    const res = await req(
      "/api/transactions",
      "POST",
      {
        tx_date: "2026-12-24",
        tx_time: "12:00",
        amount_sen: 1200,
        wallet: "mae",
        category: "food",
        merchant: "Test",
      },
      { origin: "https://evil.example" }
    );
    expect(res.status).toBe(403);
  });

  it("stops streaming oversized login bodies without content-length", async () => {
    let sent = 0;
    const body = new ReadableStream({
      pull(c) {
        if (sent++ > 50) return c.close();
        c.enqueue(new Uint8Array(1000));
      },
    });
    const res = await worker.fetch(
      new Request("https://budget.example.workers.dev/api/login", {
        method: "POST",
        body,
        duplex: "half",
      } as RequestInit),
      env
    );
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(10);
  });

  it("invalidates sessions on logout and master token rotation", async () => {
    expect((await req("/api/logout", "POST")).status).toBe(200);
    expect((await req("/api/transactions")).status).toBe(401);
    const res = await loginReq(env.APP_TOKEN);
    session = res.headers.get("set-cookie")!.split(";")[0];
    env.APP_TOKEN = "rotated-master-token-999";
    expect((await req("/api/transactions")).status).toBe(401);
  });
});

describe("transactions & AES-256-GCM encryption", () => {
  it("encrypts merchant and note in D1, supports CRUD, insights, and audit log", async () => {
    const created: any = await (
      await req("/api/transactions", "POST", {
        tx_date: "2026-12-24",
        tx_time: "09:15",
        amount_sen: 1450,
        wallet: "mae",
        category: "food",
        merchant: "Secret Nasi Lemak",
        note: "Private note 123",
      })
    ).json();

    expect(created.merchant).toBe("Secret Nasi Lemak");

    // Confirm raw SQLite row stores ciphertext, NEVER plaintext!
    const rawRow = dbRef.raw.prepare("SELECT merchant_enc, note_enc FROM transactions WHERE id = ?").get(created.id) as any;
    expect(rawRow.merchant_enc).toMatch(/^v1:/);
    expect(rawRow.merchant_enc).not.toContain("Secret Nasi Lemak");
    expect(rawRow.note_enc).toMatch(/^v1:/);
    expect(rawRow.note_enc).not.toContain("Private note 123");

    const listed: any = await (await req("/api/transactions?month=2026-12")).json();
    expect(listed).toHaveLength(1);
    expect(listed[0].merchant).toBe("Secret Nasi Lemak");

    const updated: any = await (
      await req(`/api/transactions/${created.id}`, "PUT", {
        tx_date: "2026-12-24",
        tx_time: "09:15",
        amount_sen: 1650,
        wallet: "rhb",
        category: "food",
        merchant: "Updated Cafe",
        note: "Edited",
      })
    ).json();
    expect(updated.amount_sen).toBe(1650);
    expect(updated.wallet).toBe("rhb");

    const ins: any = await (await req("/api/insights?month=2026-12")).json();
    expect(ins.total_sen).toBe(1650);
    expect(ins.by_wallet.rhb).toBe(1650);

    const audit: any = await (await req("/api/audit")).json();
    expect(audit.some((a: any) => a.action === "create")).toBe(true);
    expect(audit.some((a: any) => a.action === "update")).toBe(true);

    expect((await req(`/api/transactions/${created.id}`, "DELETE")).status).toBe(200);
    expect(await (await req("/api/transactions?month=2026-12")).json()).toEqual([]);
  });

  it("exports CSV with safe headers", async () => {
    await req("/api/transactions", "POST", {
      tx_date: "2026-12-24",
      tx_time: "10:00",
      amount_sen: 5000,
      wallet: "rhb",
      category: "transport",
      merchant: "Petronas",
      note: "Fuel",
    });
    const res = await req("/api/export?format=csv&month=2026-12");
    expect(res.status).toBe(200);
    const csv = await res.text();
    expect(csv).toContain("Petronas");
    expect(csv).toContain("50.00");
  });
});

describe("write-only webhooks & deduplication", () => {
  it("allows webhook_write token to insert Apple Pay & dedup repeats, but NOT read data", async () => {
    const tok: any = await (
      await req("/api/tokens", "POST", { label: "iPhone", scope: "webhook_write" })
    ).json();

    // Write-only token MUST fail on authenticated read endpoints
    expect(
      (await req("/api/transactions", "GET", undefined, { authorization: `Bearer ${tok.token}` }, "")).status
    ).toBe(401);

    const payload = {
      amount: "22.50",
      merchant: "FamilyMart KL Sentral",
      card_or_pass: "RHB Bank Debit",
      timestamp: "2026-12-24T12:04:00+08:00",
    };

    const r1: any = await (
      await req("/api/webhook/apple-pay", "POST", payload, { authorization: `Bearer ${tok.token}` }, "")
    ).json();
    expect(r1.ok).toBe(true);
    expect(r1.duplicate).toBe(false);
    expect(r1.saved).toBe(true);
    expect(r1.summary).toContain("RM 22.50");

    // Repeat within ±10 min -> deduplicated, summary omitted so Shortcuts stays silent
    const r2: any = await (
      await req(
        "/api/webhook/apple-pay",
        "POST",
        { ...payload, timestamp: "2026-12-24T12:07:00+08:00" },
        { authorization: `Bearer ${tok.token}` },
        ""
      )
    ).json();
    expect(r2.ok).toBe(true);
    expect(r2.duplicate).toBe(true);
    expect(r2.saved).toBe(false);
    expect("summary" in r2).toBe(false);
    expect(r2.id).toBe(r1.id);

    // Parses RM-prefixed amount and falls back to body.text
    const r3: any = await (
      await req(
        "/api/webhook/apple-pay",
        "POST",
        { amount: "RM 18.50", merchant: "ZUS Coffee", card_or_pass: "MAE", timestamp: "2026-12-24T15:00:00+08:00" },
        { authorization: `Bearer ${tok.token}` },
        ""
      )
    ).json();
    expect(r3.ok).toBe(true);
    expect(r3.summary).toContain("RM 18.50");

    const r4: any = await (
      await req(
        "/api/webhook/apple-pay",
        "POST",
        { text: "Paid RM 9.90 at Mamak using TNG", timestamp: "2026-12-24T16:00:00+08:00" },
        { authorization: `Bearer ${tok.token}` },
        ""
      )
    ).json();
    expect(r4.ok).toBe(true);
    expect(r4.summary).toContain("RM 9.90");

    // Empty/invalid Apple Pay payload -> 400 and audited as apple_pay_ignored
    const badRes = await req("/api/webhook/apple-pay", "POST", {}, { authorization: `Bearer ${tok.token}` }, "");
    expect(badRes.status).toBe(400);
    const auditLogs: any = await (await req("/api/audit")).json();
    expect(auditLogs.some((a: any) => a.action === "apple_pay_ignored")).toBe(true);

    const list: any = await (await req("/api/transactions?month=2026-12")).json();
    expect(list).toHaveLength(3);
    expect(list.some((t: any) => t.wallet === "rhb" && t.source === "apple_pay")).toBe(true);

    // Revoking token immediately blocks further writes
    expect((await req(`/api/tokens/${tok.id}`, "DELETE")).status).toBe(200);
    expect(
      (await req("/api/webhook/apple-pay", "POST", payload, { authorization: `Bearer ${tok.token}` }, "")).status
    ).toBe(401);
  });

  it("filters promo/incoming notifications, logs real spending, and deduplicates against Apple Pay", async () => {
    const tok: any = await (
      await req("/api/tokens", "POST", { label: "Alerts", scope: "webhook_write" })
    ).json();
    const auth = { authorization: `Bearer ${tok.token}` };

    // Promo with fake account number -> HTTP 200 ignored, audited with PII stripped!
    const promo: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        { app: "TNG eWallet", title: "Promo", body: "Win up to RM 10,000 cashback! Acct 1234 5678 9012 3456" },
        auth,
        ""
      )
    ).json();
    expect(promo).toMatchObject({ ok: true, ignored: true, saved: false });
    expect("summary" in promo).toBe(false);

    const auditAfterPromo: any = await (await req("/api/audit")).json();
    const ignoredLog = auditAfterPromo.find((a: any) => a.action === "notif_ignored");
    expect(ignoredLog).toBeTruthy();
    expect(ignoredLog.detail).not.toContain("1234 5678 9012 3456");
    expect(ignoredLog.detail).toContain("[ACCOUNT_REDACTED]");

    // TNG completed payment mentioning GOrewards points -> MUST still be saved!
    const tngRewards: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        {
          app: "TNG eWallet",
          title: "Payment Successful",
          body: "You paid RM 12.50 to Restoran Ali. Earned 12 GOrewards points!",
          timestamp: "2026-12-24T13:15:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(tngRewards).toMatchObject({ ok: true, ignored: false, saved: true, duplicate: false });

    // Incoming transfer -> V2 auto-logs as tx_type='income' with Income summary!
    const incoming: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        { app: "MAE", title: "DuitNow", body: "You received RM 50.00 from Ahmad" },
        auth,
        ""
      )
    ).json();
    expect(incoming).toMatchObject({ ok: true, ignored: false, saved: true, tx_type: "income" });
    expect(incoming.summary).toContain("Income +RM 50.00");

    // Real spending notification -> logged with source 'notification' and summary
    const real: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        {
          app: "MAE",
          title: "DuitNow QR Payment",
          body: "You paid RM 14.50 to Village Park",
          timestamp: "2026-12-24T12:00:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(real.ok).toBe(true);
    expect(real.ignored).toBe(false);
    expect(real.saved).toBe(true);
    expect(real.duplicate).toBe(false);
    expect(real.summary).toContain("RM 14.50");

    // Duplicate notification within ±10 min -> skipped silently
    const dup: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        {
          app: "MAE",
          title: "DuitNow QR Payment",
          body: "You paid RM 14.50 to Village Park",
          timestamp: "2026-12-24T12:03:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(dup).toMatchObject({ ok: true, ignored: false, duplicate: true, saved: false });
    expect("summary" in dup).toBe(false);

    // Apple Pay tap + RHB bank push alert within ±10 min -> deduplicated into 1 tx
    await req(
      "/api/webhook/apple-pay",
      "POST",
      {
        amount: "22.50",
        merchant: "FamilyMart",
        card_or_pass: "RHB Bank Debit",
        timestamp: "2026-12-24T14:00:00+08:00",
      },
      auth,
      ""
    );
    const rhbNotif: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        {
          app: "RHB Mobile",
          title: "Card Transaction",
          body: "RM 22.50 spent at FamilyMart",
          timestamp: "2026-12-24T14:02:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(rhbNotif).toMatchObject({ ok: true, duplicate: true, saved: false });
    expect("summary" in rhbNotif).toBe(false);

    // Apple Wallet in-app purchase alert (e.g. ZUS Coffee) -> logged cleanly & dedups against NFC tap
    const walletNotif: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        {
          app: "Wallet",
          title: "RHB Bank Debit",
          body: "RM 12.90 at ZUS Coffee",
          timestamp: "2026-12-24T16:10:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(walletNotif).toMatchObject({ ok: true, ignored: false, saved: true, duplicate: false });
    expect(walletNotif.summary).toContain("RM 12.90");
    expect(walletNotif.summary).toContain("ZUS Coffee");

    const walletTapDup: any = await (
      await req(
        "/api/webhook/apple-pay",
        "POST",
        {
          amount: "12.90",
          merchant: "ZUS Coffee",
          card_or_pass: "RHB Bank Debit",
          timestamp: "2026-12-24T16:11:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(walletTapDup).toMatchObject({ ok: true, duplicate: true, saved: false });
    expect("summary" in walletTapDup).toBe(false);

    const declined: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        { app: "Wallet", title: "ZUS Coffee", body: "RM 12.90 Declined" },
        auth,
        ""
      )
    ).json();
    expect(declined).toMatchObject({ ok: true, ignored: true, saved: false });
    expect("summary" in declined).toBe(false);

    const list: any = await (await req("/api/transactions?month=2026-12")).json();
    expect(list).toHaveLength(5);
    expect(list.some((t: any) => t.source === "notification" && t.tx_type === "income" && t.amount_sen === 5000)).toBe(true);
    expect(list.some((t: any) => t.source === "notification" && t.wallet === "mae" && t.tx_type === "expense")).toBe(true);
    expect(list.some((t: any) => t.source === "notification" && t.wallet === "tng" && t.amount_sen === 1250)).toBe(true);
    expect(list.some((t: any) => t.source === "notification" && t.wallet === "rhb" && t.category === "food" && t.amount_sen === 1290)).toBe(true);
  });
});

describe("custom banks & e-wallets", () => {
  it("supports creating, using in webhooks/insights, blocking delete while used, and removing once empty", async () => {
    const initial: any = await (await req("/api/wallets")).json();
    expect(initial.some((w: any) => w.id === "rhb" && w.name === "RHB Bank")).toBe(true);
    expect(initial.some((w: any) => w.id === "rakyat")).toBe(false);

    const created: any = await (
      await req("/api/wallets", "POST", {
        name: "GXBank",
        short: "GXBank",
        kind: "bank",
        color: "#7c3aed",
      })
    ).json();
    expect(created.id).toBe("gxbank");

    // Apple Pay webhook automatically matches the new custom wallet
    const tok: any = await (
      await req("/api/tokens", "POST", { label: "Shortcut", scope: "webhook_write" })
    ).json();
    const hook: any = await (
      await req(
        "/api/webhook/apple-pay",
        "POST",
        {
          amount: "19.90",
          merchant: "Zus Coffee",
          card_or_pass: "GXBank Debit Card",
          timestamp: "2026-12-24T13:00:00+08:00",
        },
        { authorization: `Bearer ${tok.token}` },
        ""
      )
    ).json();
    expect(hook.ok).toBe(true);

    const ins: any = await (await req("/api/insights?month=2026-12")).json();
    expect(ins.by_wallet.gxbank).toBe(1990);

    // Deleting a wallet with transactions returns 409 Conflict
    expect((await req("/api/wallets/gxbank", "DELETE")).status).toBe(409);

    // Deleting the transaction frees the wallet for removal
    expect((await req(`/api/transactions/${hook.id}`, "DELETE")).status).toBe(200);
    expect((await req("/api/wallets/gxbank", "DELETE")).status).toBe(200);

    // Cash fallback cannot be removed
    expect((await req("/api/wallets/cash", "DELETE")).status).toBe(400);
  });
});

describe("power features: split-bill, rules, category caps, recurring bills", () => {
  it("computes net spend for split bills, encrypts rules/bills in D1, applies rules on webhooks, and pays bills", async () => {
    // 1. Split-bill transaction: RM 80 paid, RM 60 reimbursed -> RM 20 net
    await req("/api/transactions", "POST", {
      tx_date: "2026-12-24",
      tx_time: "20:00",
      amount_sen: 8000,
      reimbursed_sen: 6000,
      wallet: "mae",
      category: "food",
      merchant: "Mamak Group Dinner",
      note: "Friends DuitNow back",
    });

    // 2. Category cap
    const caps: any = await (
      await req("/api/category-budgets", "PUT", { category: "food", limit_sen: 50000 })
    ).json();
    expect(caps.food).toBe(50000);

    // 3. Encrypted Merchant Auto-Rule
    const rule: any = await (
      await req("/api/rules", "POST", { pattern: "Mystery Shop", category: "health", wallet: "tng" })
    ).json();
    const rawRule = dbRef.raw.prepare("SELECT pattern_enc FROM merchant_rules WHERE id = ?").get(rule.id) as any;
    expect(rawRule.pattern_enc).toMatch(/^v1:/);
    expect(rawRule.pattern_enc).not.toContain("Mystery Shop");

    // Apple Pay webhook applies rule automatically
    const tok: any = await (
      await req("/api/tokens", "POST", { label: "Hook", scope: "webhook_write" })
    ).json();
    await req(
      "/api/webhook/apple-pay",
      "POST",
      { amount: "15.00", merchant: "Mystery Shop KL", card_or_pass: "MAE", timestamp: "2026-12-24T15:00:00+08:00" },
      { authorization: `Bearer ${tok.token}` },
      ""
    );
    const txs: any = await (await req("/api/transactions?month=2026-12")).json();
    const ruledTx = txs.find((t: any) => t.merchant === "Mystery Shop KL");
    expect(ruledTx.category).toBe("health");
    expect(ruledTx.wallet).toBe("tng");

    // 4. Recurring bill encrypted in D1 + included in upcoming_bills_sen
    const bill: any = await (
      await req("/api/recurring", "POST", {
        name: "Unifi Secret Home",
        amount_sen: 12900,
        wallet: "islam",
        category: "bills",
        due_day: 15,
      })
    ).json();
    const rawBill = dbRef.raw.prepare("SELECT name_enc FROM recurring_bills WHERE id = ?").get(bill.id) as any;
    expect(rawBill.name_enc).toMatch(/^v1:/);
    expect(rawBill.name_enc).not.toContain("Unifi Secret Home");

    const ins1: any = await (await req("/api/insights?month=2026-12")).json();
    expect(ins1.gross_sen).toBe(9500);
    expect(ins1.reimbursed_total_sen).toBe(6000);
    expect(ins1.total_sen).toBe(3500); // RM 20 net + RM 15
    expect(ins1.upcoming_bills_sen).toBe(12900);
    expect(ins1.category_budgets.food).toBe(50000);

    // Mark bill paid -> logs tx and zeroes upcoming_bills_sen for 2026-12
    const paid: any = await (
      await req(`/api/recurring/${bill.id}/pay`, "POST", { month: "2026-12" })
    ).json();
    expect(paid.bill.last_paid_month).toBe("2026-12");

    const ins2: any = await (await req("/api/insights?month=2026-12")).json();
    expect(ins2.upcoming_bills_sen).toBe(0);
    expect(ins2.total_sen).toBe(16400); // 3500 + 12900

    // Clear category cap
    const cleared: any = await (
      await req("/api/category-budgets", "PUT", { category: "food", limit_sen: 0 })
    ).json();
    expect(cleared.food).toBeUndefined();
  });

  it("logs interactive Back Tap quick-log entries directly via webhook_write token", async () => {
    const tok: any = await (
      await req("/api/tokens", "POST", { label: "Quick Log", scope: "webhook_write" })
    ).json();
    const res: any = await (
      await req(
        "/api/webhook/quick-log",
        "POST",
        {
          amount: "12.50",
          merchant: "Nasi Lemak",
          category: "🍜 Food & Drinks",
          wallet: "TNG eWallet",
        },
        { authorization: `Bearer ${tok.token}` },
        ""
      )
    ).json();
    expect(res.ok).toBe(true);
    expect(res.summary).toContain("RM 12.50");
    expect(res.summary).toContain("Nasi Lemak");

    const txs: any = await (await req("/api/transactions")).json();
    expect(txs[0]).toMatchObject({
      amount_sen: 1250,
      merchant: "Nasi Lemak",
      category: "food",
      wallet: "tng",
    });
  });
});

describe("AI fallback & MCP scopes", () => {
  it("falls back cleanly to local parser when no AI keys are configured", async () => {
    const res: any = await (
      await req("/api/ai/extract", "POST", { text: "beli kopi RM 11.90 pakai bank islam" })
    ).json();
    expect(res.provider).toBe("local-parser");
    expect(res.draft).toMatchObject({ amount_sen: 1190, wallet: "islam", category: "food" });
  });

  it("enforces mcp_read vs mcp_readwrite scopes and dry_run previews", async () => {
    const readTok: any = await (
      await req("/api/tokens", "POST", { label: "Reader", scope: "mcp_read" })
    ).json();
    const rwTok: any = await (
      await req("/api/tokens", "POST", { label: "Writer", scope: "mcp_readwrite" })
    ).json();

    // mcp_read hides log_spending from tools/list
    const listRead: any = await (
      await req(
        "/mcp",
        "POST",
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { authorization: `Bearer ${readTok.token}` },
        ""
      )
    ).json();
    expect(listRead.result.tools.map((t: any) => t.name)).not.toContain("log_spending");

    // mcp_read calling log_spending is denied
    const denyWrite: any = await (
      await req(
        "/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "log_spending",
            arguments: { amount_rm: 15, merchant: "Zus", wallet: "mae", category: "food" },
          },
        },
        { authorization: `Bearer ${readTok.token}` },
        ""
      )
    ).json();
    expect(denyWrite.error.code).toBe(-32003);

    // mcp_readwrite supports dry_run without writing
    const dry: any = await (
      await req(
        "/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "log_spending",
            arguments: { amount_rm: 16.5, merchant: "Zus Coffee", wallet: "mae", category: "food", dry_run: true },
          },
        },
        { authorization: `Bearer ${rwTok.token}` },
        ""
      )
    ).json();
    expect(dry.result.content[0].text).toContain("dry_run");
    expect(await (await req("/api/transactions?month=2026-12")).json()).toEqual([]);

    // Actual MCP write saves with source='mcp'
    const realWrite: any = await (
      await req(
        "/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "log_spending",
            arguments: { amount_rm: 16.5, merchant: "Zus Coffee", wallet: "mae", category: "food", tx_date: "2026-12-24" },
          },
        },
        { authorization: `Bearer ${rwTok.token}` },
        ""
      )
    ).json();
    expect(realWrite.result.content[0].text).toContain('"ok": true');
    const saved: any = await (await req("/api/transactions?month=2026-12")).json();
    expect(saved[0].source).toBe("mcp");
  });
});

describe("V2 money flow, balances, goals, FX & strict ad blocker", () => {
  it("blocks RM ads, auto-logs income/reload/FX, tracks live balances, goals, net worth & reconcile", async () => {
    const tok: any = await (
      await req("/api/tokens", "POST", { label: "AlertsV2", scope: "webhook_write" })
    ).json();
    const auth = { authorization: `Bearer ${tok.token}` };

    // GOpinjam RM 3,000 ad MUST be ignored silently
    const ad: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        { app: "TNG eWallet", title: "GOpinjam", body: "Borrow up to RM3,000 with GOpinjam today!" },
        auth,
        ""
      )
    ).json();
    expect(ad).toMatchObject({ ok: true, ignored: true, saved: false });
    expect("summary" in ad).toBe(false);

    // Reload notification auto-logged as neutral transfer
    const reload: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        { app: "TNG eWallet", title: "Reload", body: "Reload successful RM 100.00 into your TNG eWallet" },
        auth,
        ""
      )
    ).json();
    expect(reload).toMatchObject({ ok: true, ignored: false, saved: true, tx_type: "transfer" });

    // Salary income
    const salary: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        {
          app: "RHB Mobile",
          title: "Salary",
          body: "Salary credited RM 4,500.00 into your RHB account",
          timestamp: "2026-12-27T09:00:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(salary).toMatchObject({ ok: true, ignored: false, saved: true, tx_type: "income" });

    // Foreign currency alert (USD 1.10 -> RM 4.90 with Orig note)
    const usdRes: any = await (
      await req(
        "/api/webhook/notification",
        "POST",
        {
          app: "BIMB Mobile",
          title: "Bank Islam Card Alert",
          body: "YOU HAVE PERFORMED A TRANSACTION OF USD1.10 AT TIKTOK PAYLATER SELLER-MY.TI ON 29 DEC",
          timestamp: "2026-12-29T15:03:00+08:00",
        },
        auth,
        ""
      )
    ).json();
    expect(usdRes).toMatchObject({ ok: true, ignored: false, saved: true, tx_type: "expense" });

    // Create encrypted savings goal & top up RM 500 from RHB
    const goal: any = await (
      await req("/api/goals", "POST", {
        name: "Emergency Fund",
        icon: "🛡️",
        kind: "emergency",
        target_sen: 1500000,
        opening_sen: 100000,
        monthly_plan_sen: 50000,
      })
    ).json();
    const rawGoal = dbRef.raw.prepare("SELECT name_enc FROM savings_goals WHERE id = ?").get(goal.id) as any;
    expect(rawGoal.name_enc).toMatch(/^v1:/);
    expect(rawGoal.name_enc).not.toContain("Emergency Fund");

    await req("/api/transactions", "POST", {
      tx_type: "savings",
      tx_date: "2026-12-28",
      tx_time: "10:00",
      amount_sen: 50000,
      wallet: "rhb",
      goal_id: goal.id,
      category: "savings",
      merchant: "Emergency Fund",
      note: "",
    });

    const goalsAfter: any[] = await (await req("/api/goals")).json();
    expect(goalsAfter[0].current_sen).toBe(150000);

    // Insights verify Cash Flow, Neutral Transfer, 6-month trend & Net Worth
    const ins: any = await (await req("/api/insights?month=2026-12")).json();
    expect(ins.income_sen).toBe(450000);
    expect(ins.expense_sen).toBe(490);
    expect(ins.transfer_sen).toBe(10000);
    expect(ins.savings_sen).toBe(50000);
    expect(ins.net_flow_sen).toBe(449510);
    expect(ins.cash_flow_months).toHaveLength(6);

    // Reconcile TNG wallet to RM 250.00 -> must NOT distort income/expense cash flow!
    const rec: any = await (
      await req("/api/wallets/tng/reconcile", "POST", { actual_balance_sen: 25000 })
    ).json();
    expect(rec.balance_sen).toBe(25000);
    const insAfterRec: any = await (await req("/api/insights?month=2026-12")).json();
    expect(insAfterRec.income_sen).toBe(450000);
    expect(insAfterRec.expense_sen).toBe(490);

    // AI chat knows net worth & proposes transfer
    const aiNw: any = await (await req("/api/ai/chat", "POST", { message: "What's my net worth?", month: "2026-12" })).json();
    expect(aiNw.reply).toContain("Net worth");
    const aiTrf: any = await (
      await req("/api/ai/chat", "POST", { message: "Transfer RM 200 rhb to tng", month: "2026-12" })
    ).json();
    expect(aiTrf.proposal).toMatchObject({ tx_type: "transfer", amount_sen: 20000, wallet: "rhb", to_wallet: "tng" });
  });
});
