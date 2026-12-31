import { describe, expect, it } from "vitest";
import {
  WALLETS,
  applyMerchantRules,
  inferCategory,
  inferWalletFromCard,
  isDate,
  isLikelySpendingNotification,
  isMonth,
  isTime,
  netSen,
  parseExpenseText,
  parseRmToSen,
  resolveCategoryId,
  rm,
  safeCsvCell,
  stripPii,
  transactionsToCsv,
  validateTransactionInput,
  validateWalletInput,
} from "../src/core.ts";

describe("core money & date helpers", () => {
  it("formats sen accurately as MYR", () => {
    expect(rm(0)).toBe("RM 0.00");
    expect(rm(1850)).toBe("RM 18.50");
    expect(rm(250000)).toBe("RM 2,500.00");
    expect(rm(-500)).toBe("−RM 5.00");
  });

  it("parses RM strings into integer sen", () => {
    expect(parseRmToSen("RM 18.50")).toBe(1850);
    expect(parseRmToSen("1,234.99")).toBe(123499);
    expect(parseRmToSen(22.5)).toBe(2250);
    expect(parseRmToSen("-10")).toBe(1000); // strips non-numeric sign; negative handled by validation
    expect(parseRmToSen("abc")).toBe(0);
    expect(parseRmToSen(0)).toBe(0);
  });

  it("validates calendar dates, months, and times", () => {
    expect(isDate("2026-12-24")).toBe(true);
    expect(isDate("2026-02-30")).toBe(false);
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isTime("09:05")).toBe(true);
    expect(isTime("25:00")).toBe(false);
  });
});

describe("PII stripping & Malaysian parsers", () => {
  it("redacts account numbers, IC numbers, emails, and MY phone numbers", () => {
    const raw = "IC 990101-14-5678 acct 1234 5678 9012 3456 email a@b.com phone 012-3456789";
    const clean = stripPii(raw);
    expect(clean).not.toContain("990101-14-5678");
    expect(clean).not.toContain("1234 5678 9012 3456");
    expect(clean).not.toContain("3456");
    expect(clean).not.toContain("a@b.com");
    expect(clean).not.toContain("012-3456789");
    expect(clean).toContain("[IC_REDACTED]");
    expect(clean).toContain("[ACCOUNT_REDACTED]");
    expect(clean).toContain("[EMAIL_REDACTED]");
    expect(clean).toContain("[PHONE_REDACTED]");
  });

  it("maps Malaysian banks and wallets correctly, including RHB and custom wallets", () => {
    expect(inferWalletFromCard("RHB Bank Debit")).toBe("rhb");
    expect(inferWalletFromCard("RHB")).toBe("rhb");
    expect(inferWalletFromCard("BIMB Card")).toBe("islam");
    expect(inferWalletFromCard("Touch n Go eWallet")).toBe("tng");
    expect(inferWalletFromCard("Maybank MAE")).toBe("mae");
    expect(inferWalletFromCard("Tunai")).toBe("cash");

    const custom = [
      ...WALLETS,
      { id: "gxbank", name: "GXBank", short: "GXBank", kind: "bank" as const, color: "#7c3aed", primary: true },
    ];
    expect(inferWalletFromCard("GXBank Debit Card", custom)).toBe("gxbank");
  });

  it("validates custom wallet inputs", () => {
    const ok = validateWalletInput({ name: "CIMB Bank", short: "CIMB", kind: "bank", color: "#be123c" });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.data).toMatchObject({ name: "CIMB Bank", short: "CIMB", kind: "bank", primary: true });

    expect(validateWalletInput({ name: "" }).ok).toBe(false);
  });

  it("filters bank push notifications to keep only spending alerts", () => {
    expect(isLikelySpendingNotification("MAE: You paid RM 14.50 to Village Park via DuitNow QR").ok).toBe(true);
    expect(isLikelySpendingNotification("RHB: Debit Card purchase of RM 22.50 at FamilyMart").ok).toBe(true);
    expect(isLikelySpendingNotification("TNG eWallet: RM 4.80 paid for PLUS RFID Toll").ok).toBe(true);
    expect(isLikelySpendingNotification("TNG eWallet: You paid RM12.50 to Restoran Ali. Earned 12 GOrewards points!").ok).toBe(true);
    expect(isLikelySpendingNotification("MAE: Payment of RM 18.00 successful! Earn cashback next time").ok).toBe(true);
    expect(isLikelySpendingNotification("Bank Islam: Payment of RM 98.00 successful").ok).toBe(true);
    expect(isLikelySpendingNotification("RHB Debit Card ending 1234 used at ZUS COFFEE for RM 14.50 approved").ok).toBe(true);
    expect(isLikelySpendingNotification("Pembayaran berjaya RM 32.00 di PETRONAS").ok).toBe(true);
    expect(isLikelySpendingNotification("Wallet\nZUS Coffee\nRM 12.90").ok).toBe(true);
    expect(isLikelySpendingNotification("Wallet\nRHB Bank Debit\nRM 12.90 at ZUS Coffee").ok).toBe(true);

    expect(isLikelySpendingNotification("Your OTP for RM 50.00 is 123456").ok).toBe(false);
    expect(isLikelySpendingNotification("Wallet\nZUS Coffee\nRM 12.90 Declined").ok).toBe(false);
    expect(isLikelySpendingNotification("RHB: Payment of RM 18.00 unsuccessful due to insufficient balance").ok).toBe(false);
    expect(isLikelySpendingNotification("Win up to RM 10,000 cashback this weekend!").ok).toBe(false);
    expect(isLikelySpendingNotification("Earn 500 reward points when you spend RM 50").ok).toBe(false);
    expect(isLikelySpendingNotification("You received RM 50.00 from Ali").ok).toBe(false);
    expect(isLikelySpendingNotification("Reload successful RM 100.00 into your TNG eWallet").ok).toBe(false);
    expect(isLikelySpendingNotification("Welcome to MAE! Check out new features").ok).toBe(false);
    expect(isLikelySpendingNotification("TNG eWallet Last chance for RM888! Get Soundbox Pocket for RM125 by 31 Dec").ok).toBe(false);
    expect(isLikelySpendingNotification("TNG eWallet Reload eWallet, get 10% cashback! top up min RM30").ok).toBe(false);
    expect(isLikelySpendingNotification("RHB Mobile Banking Daily Check-in Ready! Log in now to claim your exclusive Daily Rewards!").ok).toBe(false);
    expect(isLikelySpendingNotification("BIMB Mobile You have a transaction to approve").ok).toBe(false);
    expect(isLikelySpendingNotification("TNG eWallet You've just earned 3 points!").ok).toBe(false);
  });

  it("parses BM/EN natural spending text", () => {
    const fixed = { date: "2026-12-24", time: "12:00", month: "2026-12" };
    const p1 = parseExpenseText("beli nasi campur RM 12.50 pakai MAE", fixed);
    expect(p1).toMatchObject({ amount_sen: 1250, wallet: "mae", category: "food", tx_date: "2026-12-24" });

    const p2 = parseExpenseText("isi minyak Petron RM 50 rhb bank", fixed);
    expect(p2).toMatchObject({ amount_sen: 5000, wallet: "rhb", category: "transport" });

    const p3 = parseExpenseText("topup toll RM 30 tng", fixed);
    expect(p3).toMatchObject({ amount_sen: 3000, wallet: "tng", category: "transport" });
    expect(inferCategory("CelcomDigi Postpaid")).toBe("bills");
  });

  it("validates transaction input strictly", () => {
    expect(
      validateTransactionInput({
        amount_sen: 1500,
        tx_date: "2026-12-24",
        tx_time: "12:00",
        wallet: "mae",
        category: "food",
        merchant: "Mamak",
        note: "",
      }).ok
    ).toBe(true);

    expect(
      validateTransactionInput({
        amount_sen: -100,
        tx_date: "2026-12-24",
        tx_time: "12:00",
        wallet: "mae",
        category: "food",
        merchant: "Mamak",
      }).ok
    ).toBe(false);

    expect(
      validateTransactionInput({
        amount_sen: 1500,
        tx_date: "2026-02-30",
        tx_time: "12:00",
        wallet: "mae",
        category: "food",
        merchant: "Mamak",
      }).ok
    ).toBe(false);
  });

  it("protects CSV export against formula injection", () => {
    expect(safeCsvCell("=SUM(A1:A2)")).toBe(`"'=SUM(A1:A2)"`);
    const csv = transactionsToCsv([
      {
        id: "tx_1",
        tx_date: "2026-12-24",
        tx_time: "12:00",
        amount_sen: 1250,
        reimbursed_sen: 0,
        wallet: "mae",
        category: "food",
        merchant: "+EvilCorp",
        note: 'Quote "test"',
        source: "manual",
        audit_id: "aud_1",
        created_at: 1,
        updated_at: 1,
      },
    ]);
    expect(csv).toContain(`"'+EvilCorp"`);
    expect(csv).toContain(`"Quote ""test"""`);
  });

  it("handles split-bill net math, merchant rules, and multi-line TNG OCR text", () => {
    expect(netSen({ amount_sen: 8000, reimbursed_sen: 6000 })).toBe(2000);
    expect(netSen({ amount_sen: 1000, reimbursed_sen: 1500 })).toBe(0);
    expect(
      validateTransactionInput({
        amount_sen: 5000,
        reimbursed_sen: 6000,
        tx_date: "2026-12-24",
        tx_time: "12:00",
        wallet: "tng",
        category: "food",
        merchant: "Mamak",
      }).ok
    ).toBe(false);

    const ruled = applyMerchantRules(
      {
        tx_date: "2026-12-24",
        tx_time: "12:00",
        amount_sen: 1500,
        wallet: "mae",
        category: "other",
        merchant: "Kopi Saigon Bangsar",
        note: "",
        source: "apple_pay",
      },
      [
        { id: "r1", pattern: "kopi", category: "shopping", wallet: null, created_at: 1 },
        { id: "r2", pattern: "kopi saigon", category: "food", wallet: "tng", created_at: 2 },
      ]
    );
    expect(ruled.category).toBe("food");
    expect(ruled.wallet).toBe("tng");

    const ocr = "Payment Successful\n-RM 12.50\nPaid to\nRestoran Ali Maju\nTouch 'n Go eWallet\n24/12/2026 16:00";
    const parsed = parseExpenseText(ocr, { date: "2026-12-24", time: "16:00", month: "2026-12" });
    expect(parsed).toMatchObject({
      amount_sen: 1250,
      wallet: "tng",
      merchant: "Restoran Ali Maju",
      category: "food",
    });

    const walletInline = parseExpenseText("Wallet\nRHB Bank Debit\nRM 12.90 at ZUS Coffee", {
      date: "2026-12-31",
      time: "11:10",
      month: "2026-12",
    });
    expect(walletInline).toMatchObject({
      amount_sen: 1290,
      wallet: "rhb",
      merchant: "ZUS Coffee",
      category: "food",
    });

    const walletPlain = parseExpenseText("Wallet\nZUS Coffee\nRM 12.90", {
      date: "2026-12-31",
      time: "11:10",
      month: "2026-12",
    });
    expect(walletPlain).toMatchObject({
      amount_sen: 1290,
      merchant: "ZUS Coffee",
      category: "food",
    });

    expect(resolveCategoryId("🍜 Food & Drinks")).toBe("food");
    expect(resolveCategoryId("⛽ Transport & Petrol")).toBe("transport");
    expect(resolveCategoryId("bills")).toBe("bills");
  });
});
