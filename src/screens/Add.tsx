import { useMemo, useState, type ChangeEvent } from "react";
import { api, ApiError } from "../api.ts";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  catOf,
  nowMY,
  parseRmToSen,
  rm,
  type AnyCategoryId,
  type SavingsGoal,
  type SourceId,
  type Transaction,
  type TransactionInput,
  type TxType,
  type WalletDef,
  type WalletId,
} from "../core.ts";
import { enqueueOfflineTx } from "../offline.ts";
import { compressImageToDataUrl } from "../photo.ts";

type Mode = "manual" | "receipt" | "text" | "shortcut" | "busy" | "confirm";
const SEG_MODES: Array<{ id: "manual" | "receipt" | "text" | "shortcut"; label: string }> = [
  { id: "manual", label: "✏️ Manual" },
  { id: "receipt", label: "📸 Receipt" },
  { id: "text", label: "💬 Text" },
  { id: "shortcut", label: "⚡ Auto" },
];

export function Add({
  initialMode = "manual",
  initialType = "expense",
  initialGoalId = null,
  initialDraft = null,
  wallets,
  goals,
  recentTransactions,
  inSheet = false,
  onCancel,
  onSaved,
  onCreateGoal,
  onToast,
}: {
  initialMode?: "hub" | "receipt" | "text" | "manual" | "confirm";
  initialType?: TxType;
  initialGoalId?: string | null;
  initialDraft?: TransactionInput | null;
  wallets: WalletDef[];
  goals: SavingsGoal[];
  recentTransactions: Transaction[];
  inSheet?: boolean;
  onCancel: () => void;
  onSaved: (txDate: string, keepOpen?: boolean) => void;
  onCreateGoal?: () => void;
  onToast: (msg: string) => void;
}) {
  const now = nowMY();
  const normalizedInitial: Mode = initialDraft
    ? "confirm"
    : initialMode === "hub"
    ? "manual"
    : initialMode;

  const [mode, setMode] = useState<Mode>(normalizedInitial);
  const [txType, setTxType] = useState<TxType>(initialDraft?.tx_type ?? initialType);
  const [error, setError] = useState("");
  const [textInput, setTextInput] = useState("");
  const [imageData, setImageData] = useState<string | null>(null);
  const [provider, setProvider] = useState(initialDraft ? "prefilled" : "");
  const [saving, setSaving] = useState(false);

  const [amountRm, setAmountRm] = useState(
    initialDraft ? (initialDraft.amount_sen / 100).toFixed(2) : ""
  );
  const [merchant, setMerchant] = useState(initialDraft?.merchant ?? "");
  const [wallet, setWallet] = useState<WalletId>(initialDraft?.wallet ?? wallets[0]?.id ?? "rhb");
  const [toWallet, setToWallet] = useState<WalletId>(
    initialDraft?.to_wallet ?? wallets.find((w) => w.id !== (initialDraft?.wallet ?? wallets[0]?.id))?.id ?? wallets[0]?.id ?? "tng"
  );
  const [goalId, setGoalId] = useState<string | null>(
    initialDraft?.goal_id ?? initialGoalId ?? goals[0]?.id ?? null
  );
  const [category, setCategory] = useState<AnyCategoryId>(
    initialDraft?.category ?? (initialType === "income" ? "salary" : initialType === "transfer" ? "transfer" : initialType === "savings" ? "savings" : "food")
  );
  const [splitOn, setSplitOn] = useState((initialDraft?.reimbursed_sen ?? 0) > 0);
  const [reimbRm, setReimbRm] = useState(
    (initialDraft?.reimbursed_sen ?? 0) > 0 ? ((initialDraft?.reimbursed_sen ?? 0) / 100).toFixed(2) : ""
  );
  const [txDate, setTxDate] = useState(initialDraft?.tx_date ?? now.date);
  const [txTime, setTxTime] = useState(initialDraft?.tx_time ?? now.time);
  const [note, setNote] = useState(initialDraft?.note ?? "");
  const [source, setSource] = useState<SourceId>(initialDraft?.source ?? "manual");

  const recentMerchants = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const t of recentTransactions) {
      if ((t.tx_type ?? "expense") !== "expense") continue;
      const m = t.merchant.trim();
      if (m && !seen.has(m.toLowerCase())) {
        seen.add(m.toLowerCase());
        out.push(m);
        if (out.length >= 6) break;
      }
    }
    return out;
  }, [recentTransactions]);

  function switchType(next: TxType) {
    setTxType(next);
    setError("");
    if (next === "expense") setCategory("food");
    else if (next === "income") setCategory("salary");
    else if (next === "transfer") {
      setCategory("transfer");
      if (toWallet === wallet) {
        const alt = wallets.find((w) => w.id !== wallet);
        if (alt) setToWallet(alt.id);
      }
    } else if (next === "savings") {
      setCategory("savings");
      if (!goalId && goals[0]) setGoalId(goals[0].id);
    }
  }

  function resetFormForNext() {
    const fresh = nowMY();
    setAmountRm("");
    setMerchant("");
    setNote("");
    setReimbRm("");
    setSplitOn(false);
    setTextInput("");
    setImageData(null);
    setProvider("");
    setTxDate(fresh.date);
    setTxTime(fresh.time);
    setError("");
    setMode("manual");
  }

  function applyDraft(d: TransactionInput, prov: string) {
    const nextType: TxType = d.tx_type ?? "expense";
    setTxType(nextType);
    setAmountRm((d.amount_sen / 100).toFixed(2));
    setMerchant(d.merchant);
    setWallet(d.wallet);
    if (d.to_wallet) setToWallet(d.to_wallet);
    if (d.goal_id) setGoalId(d.goal_id);
    setCategory(d.category);
    setTxDate(d.tx_date);
    setTxTime(d.tx_time);
    setNote(d.note);
    setSource(d.source);
    setProvider(prov);
    setMode("confirm");
  }

  async function onPickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setImageData(dataUrl);
    } catch {
      setError("Could not read this image. Try another photo.");
    }
  }

  async function runExtract(payload: { image?: string; text?: string }) {
    setError("");
    setMode("busy");
    try {
      const res = await api.aiExtract({ ...payload, tx_type: txType });
      applyDraft(res.draft, res.provider);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "AI extraction failed");
      setMode(payload.image ? "receipt" : "text");
    }
  }

  function addPreset(rmValue: number) {
    const current = parseFloat(amountRm);
    const next = Number.isFinite(current) && current > 0 ? current + rmValue : rmValue;
    setAmountRm(next.toFixed(2));
  }

  async function save(keepOpen = false) {
    const amount_sen = parseRmToSen(amountRm);
    if (amount_sen <= 0) {
      setError("Enter a valid RM amount");
      return;
    }
    if (txType === "transfer" && wallet === toWallet) {
      setError("Pick two different wallets for a transfer");
      return;
    }
    const reimbursed_sen =
      txType === "expense" && splitOn && reimbRm.trim()
        ? Math.min(amount_sen, parseRmToSen(reimbRm))
        : 0;

    const fromShort = wallets.find((w) => w.id === wallet)?.short ?? wallet.toUpperCase();
    const toShort = wallets.find((w) => w.id === toWallet)?.short ?? toWallet.toUpperCase();
    const goalObj = goals.find((g) => g.id === goalId);
    const resolvedMerchant =
      merchant.trim() ||
      (txType === "transfer"
        ? `${fromShort} → ${toShort}`
        : txType === "savings"
        ? goalObj?.name ?? "Savings"
        : catOf(category, txType).name);

    setSaving(true);
    setError("");
    const payload: TransactionInput = {
      tx_type: txType,
      tx_date: txDate,
      tx_time: txTime,
      amount_sen,
      reimbursed_sen,
      wallet,
      to_wallet: txType === "transfer" ? toWallet : null,
      goal_id: txType === "savings" ? goalId : null,
      category: txType === "transfer" ? "transfer" : txType === "savings" ? "savings" : category,
      merchant: resolvedMerchant,
      note: note.trim(),
      source,
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueOfflineTx(payload);
      onToast("Saved offline — will sync when online");
      onSaved(txDate, keepOpen);
      if (keepOpen) resetFormForNext();
      return;
    }

    try {
      await api.createTx(payload);
      const msg =
        txType === "income"
          ? `Saved +${rm(amount_sen)}`
          : txType === "transfer"
          ? `Transferred ${rm(amount_sen)}`
          : txType === "savings"
          ? `Saved ${rm(amount_sen)} to goal`
          : `Saved ${rm(amount_sen - reimbursed_sen)}`;
      onToast(msg);
      onSaved(txDate, keepOpen);
      if (keepOpen) resetFormForNext();
    } catch (err) {
      if (!(err instanceof ApiError)) {
        enqueueOfflineTx(payload);
        onToast("No signal — saved offline to sync later");
        onSaved(txDate, keepOpen);
        if (keepOpen) resetFormForNext();
        return;
      }
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const segIdx = SEG_MODES.findIndex((m) => m.id === mode);
  const showSegBar = mode !== "busy" && mode !== "confirm";
  const presets = txType === "income" || txType === "savings" ? [100, 300, 500, 1000] : [5, 10, 20, 50];
  const amtSenPreview = parseRmToSen(amountRm);
  const selectedGoal = goals.find((g) => g.id === goalId);

  const txForm = (
    <div className="stagger-in">
      <div className="seg-slide" style={{ gridTemplateColumns: "repeat(4, 1fr)", marginBottom: 10 }} role="tablist">
        <div
          className="seg-thumb"
          style={{
            width: "calc((100% - 6px) / 4)",
            transform: `translateX(${["expense", "income", "transfer", "savings"].indexOf(txType) * 100}%)`,
          }}
        />
        {(
          [
            ["expense", "Expense"],
            ["income", "Income"],
            ["transfer", "Transfer"],
            ["savings", "Savings"],
          ] as Array<[TxType, string]>
        ).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={txType === id}
            className={txType === id ? "on" : ""}
            onClick={() => switchType(id)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {error && <div className="error-box">{error}</div>}

      <div className="card">
        <div className="big-amt-wrap">
          <span className="big-amt-prefix">RM</span>
          <input
            id="f-amt"
            className="big-amt-input"
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            placeholder="0.00"
            value={amountRm}
            onChange={(e) => setAmountRm(e.target.value)}
          />
        </div>
        <div className="amt-presets">
          {presets.map((v) => (
            <button key={v} type="button" onClick={() => addPreset(v)}>
              +RM{v}
            </button>
          ))}
        </div>

        {txType === "expense" && (
          <>
            {recentMerchants.length > 0 && (
              <>
                <label>Recent Merchants</label>
                <div className="scroll-chips" style={{ paddingTop: 2 }}>
                  {recentMerchants.map((m) => (
                    <button key={m} type="button" className="chip" onClick={() => setMerchant(m)}>
                      {m}
                    </button>
                  ))}
                </div>
              </>
            )}
            <label htmlFor="f-mer">Merchant / Description</label>
            <input
              id="f-mer"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="e.g. Nasi Lemak, Petronas"
            />
            <label>Paid From</label>
            <div className="chips">
              {wallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`chip ${wallet === w.id ? "on" : ""}`}
                  onClick={() => setWallet(w.id)}
                >
                  <span className="wdot" style={{ background: w.color }} />
                  {w.short}
                </button>
              ))}
            </div>
            <label>Category</label>
            <div className="cat-grid" role="group" aria-label="Category">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cat-tile ${category === c.id ? "on" : ""}`}
                  onClick={() => setCategory(c.id)}
                >
                  <span>{c.icon}</span>
                  {c.name.replace(" & ", "/").split(" ")[0]}
                </button>
              ))}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Split bill with friends?</span>
              <button
                type="button"
                className={`toggle ${splitOn ? "on" : ""}`}
                aria-label="Toggle split bill"
                onClick={() => setSplitOn((v) => !v)}
              >
                <i />
              </button>
            </div>
            {splitOn && (
              <div className="row" style={{ marginTop: 8, gap: 6 }}>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Friend's share (RM)"
                  value={reimbRm}
                  onChange={(e) => setReimbRm(e.target.value)}
                />
                <button
                  type="button"
                  className="btn alt sm"
                  onClick={() => setReimbRm(amtSenPreview > 0 ? (amtSenPreview / 200).toFixed(2) : "")}
                >
                  ½
                </button>
              </div>
            )}
          </>
        )}

        {txType === "income" && (
          <>
            <label htmlFor="f-inc-src">Source / Description</label>
            <input
              id="f-inc-src"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="e.g. Salary, Freelance, ASB Dividend"
            />
            <label>Received Into</label>
            <div className="chips">
              {wallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`chip ${wallet === w.id ? "on" : ""}`}
                  onClick={() => setWallet(w.id)}
                >
                  <span className="wdot" style={{ background: w.color }} />
                  {w.short}
                </button>
              ))}
            </div>
            <label>Income Type</label>
            <div className="cat-grid">
              {INCOME_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cat-tile ${category === c.id ? "on" : ""}`}
                  onClick={() => setCategory(c.id)}
                >
                  <span>{c.icon}</span>
                  {c.name}
                </button>
              ))}
            </div>
            <div className="callout inc">Adds to Money In, Net Cash Flow, and wallet balance.</div>
          </>
        )}

        {txType === "transfer" && (
          <>
            <label>From Wallet</label>
            <div className="chips">
              {wallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`chip ${wallet === w.id ? "on" : ""}`}
                  onClick={() => setWallet(w.id)}
                >
                  <span className="wdot" style={{ background: w.color }} />
                  {w.short}
                </button>
              ))}
            </div>
            <div style={{ textAlign: "center" }}>
              <button
                type="button"
                className="swap-btn"
                title="Swap wallets"
                onClick={() => {
                  const prevFrom = wallet;
                  setWallet(toWallet);
                  setToWallet(prevFrom);
                }}
              >
                ⇅
              </button>
            </div>
            <label style={{ marginTop: 2 }}>To Wallet</label>
            <div className="chips">
              {wallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`chip ${toWallet === w.id ? "on" : ""}`}
                  onClick={() => setToWallet(w.id)}
                >
                  <span className="wdot" style={{ background: w.color }} />
                  {w.short}
                </button>
              ))}
            </div>
            <div className="callout trf">Neutral transfer — moves balances without distorting spending or income.</div>
          </>
        )}

        {txType === "savings" && (
          <>
            <label>From Spendable Wallet</label>
            <div className="chips">
              {wallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`chip ${wallet === w.id ? "on" : ""}`}
                  onClick={() => setWallet(w.id)}
                >
                  <span className="wdot" style={{ background: w.color }} />
                  {w.short}
                </button>
              ))}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <label style={{ margin: 0 }}>To Savings Goal / Tabung</label>
              {onCreateGoal && (
                <button type="button" className="link" style={{ fontSize: 12, padding: 0 }} onClick={onCreateGoal}>
                  + New Goal
                </button>
              )}
            </div>
            {goals.length === 0 ? (
              <div className="callout sav">No goals yet — create one in the Savings tab or save untagged.</div>
            ) : (
              <div className="cat-grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 6 }}>
                {goals.map((gl) => (
                  <button
                    key={gl.id}
                    type="button"
                    className={`cat-tile ${goalId === gl.id ? "on" : ""}`}
                    onClick={() => setGoalId(gl.id)}
                  >
                    <span>{gl.icon}</span>
                    {gl.name}
                  </button>
                ))}
              </div>
            )}
            {selectedGoal && (
              <div className="callout sav">
                {selectedGoal.icon} {selectedGoal.name}: {rm(selectedGoal.current_sen).replace(".00", "")} →{" "}
                <b className="num">
                  {rm(selectedGoal.current_sen + amtSenPreview).replace(".00", "")} (
                  {Math.min(100, Math.round(((selectedGoal.current_sen + amtSenPreview) / Math.max(1, selectedGoal.target_sen)) * 100))}%)
                </b>
              </div>
            )}
          </>
        )}

        <div className="grid2">
          <div>
            <label htmlFor="f-date">Date</label>
            <input id="f-date" type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="f-time">Time</label>
            <input id="f-time" type="time" value={txTime} onChange={(e) => setTxTime(e.target.value)} />
          </div>
        </div>
        <label htmlFor="f-note">Note (optional)</label>
        <input id="f-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional detail" />
      </div>

      <div className="sheet-sticky-foot">
        <div className="row" style={{ gap: 8 }}>
          <button className="btn alt sm" style={{ padding: "12px 14px" }} disabled={saving} onClick={() => void save(true)}>
            + Another
          </button>
          <button className="btn" style={{ flex: 1, margin: 0 }} disabled={saving} onClick={() => void save(false)}>
            {saving
              ? "Saving…"
              : txType === "income"
              ? "Save Income"
              : txType === "transfer"
              ? "Save Transfer"
              : txType === "savings"
              ? "Move to Savings"
              : "Save Expense"}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div>
      {!inSheet && (
        <button className="link" onClick={onCancel}>
          ‹ Home
        </button>
      )}
      {showSegBar && (
        <div
          className="seg-slide"
          style={{ gridTemplateColumns: `repeat(${SEG_MODES.length}, 1fr)`, marginBottom: 10 }}
          role="tablist"
        >
          <div
            className="seg-thumb"
            style={{
              width: `calc((100% - 6px) / ${SEG_MODES.length})`,
              transform: `translateX(${Math.max(0, segIdx) * 100}%)`,
            }}
          />
          {SEG_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              className={mode === m.id ? "on" : ""}
              onClick={() => {
                setError("");
                setMode(m.id);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      {mode === "busy" && (
        <div style={{ padding: "56px 0", textAlign: "center" }}>
          <div className="spinner" />
          <h2 style={{ textTransform: "none", fontSize: 18, color: "var(--ink)", margin: "0 0 6px" }}>
            AI Extracting Details…
          </h2>
          <p className="sub">Parsing amount, merchant, wallet &amp; category safely.</p>
        </div>
      )}

      {mode === "receipt" && (
        <div className="stagger-in">
          <p className="sub" style={{ marginBottom: 10 }}>
            Upload a DuitNow receipt, bank slip, or store receipt (supports RM &amp; foreign currency).
          </p>
          {error && <div className="error-box">{error}</div>}
          <div className="preview-box">
            {imageData ? <img src={imageData} alt="Selected receipt" /> : <div style={{ fontSize: 36 }}>🧾</div>}
          </div>
          <label className="btn alt" htmlFor="slip-file" style={{ marginTop: 0 }}>
            {imageData ? "Choose Different Image" : "Take or Choose Photo"}
          </label>
          <input id="slip-file" type="file" accept="image/*" style={{ display: "none" }} onChange={onPickFile} />
          <label htmlFor="slip-note">Extra hint (optional)</label>
          <input id="slip-note" value={textInput} onChange={(e) => setTextInput(e.target.value)} placeholder="e.g. paid with RHB Bank" />
          {imageData && (
            <button className="btn" onClick={() => void runExtract({ image: imageData, text: textInput })}>
              Extract Transaction Details
            </button>
          )}
        </div>
      )}

      {mode === "text" && (
        <div className="stagger-in">
          <p className="sub" style={{ marginBottom: 10 }}>
            Type naturally in English or Bahasa Melayu — expense, income, or transfer!
          </p>
          {error && <div className="error-box">{error}</div>}
          <div className="card">
            <textarea
              id="ai-text"
              rows={3}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="e.g. beli nasi campur RM 12.50 pakai RHB"
            />
            <div className="scroll-chips" style={{ marginTop: 8 }}>
              {[
                "beli nasi campur RM 12.50 pakai RHB",
                "isi minyak Petron RM 50 bank islam",
                "topup TNG RM 100 from RHB",
                "salary RM 4500 into RHB",
              ].map((ex) => (
                <button key={ex} type="button" className="chip" onClick={() => setTextInput(ex)}>
                  {ex.slice(0, 22)}…
                </button>
              ))}
            </div>
          </div>
          <button className="btn" disabled={!textInput.trim()} onClick={() => void runExtract({ text: textInput })}>
            Parse with AI
          </button>
        </div>
      )}

      {mode === "shortcut" && (
        <div className="stagger-in">
          <div className="card tight">
            <b>1. Double-Tap Quick Log (Best for TNG!)</b>
            <p className="small" style={{ marginTop: 4 }}>
              Back Tap → <b>DuitLog - Quick Log</b> asks Price, What is it, Category &amp; Wallet in 5 seconds.
            </p>
          </div>
          <div className="card tight">
            <b>2. Bank &amp; Wallet Push Alerts (Hands-Free!)</b>
            <p className="small" style={{ marginTop: 4 }}>
              Automation → Notification (<b>Wallet</b>, BIMB, TNG, RHB) → Run <b>DuitLog - Bank Notification Helper</b>. Auto-detects Expenses, Income &amp; Reloads while blocking ads silently!
            </p>
          </div>
          <div className="card tight">
            <b>3. Apple Pay NFC Tap</b>
            <p className="small" style={{ marginTop: 4 }}>
              Automation → Transaction → Run <b>DuitLog - Apple Pay Helper</b>.
            </p>
          </div>
          <button className="btn alt" onClick={onCancel}>
            Done
          </button>
        </div>
      )}

      {mode === "manual" && txForm}

      {mode === "confirm" && (
        <>
          <div className="notice" style={{ marginBottom: 8 }}>
            Draft parsed{provider ? ` via ${provider}` : ""}. Review before saving:
          </div>
          {txForm}
        </>
      )}
    </div>
  );
}
