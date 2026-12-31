import { useState } from "react";
import { api, ApiError } from "../api.ts";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  SOURCE_LABELS,
  catOf,
  nowMY,
  parseRmToSen,
  rm,
  type AnyCategoryId,
  type CategoryId,
  type SavingsGoal,
  type Transaction,
  type TransactionInput,
  type TxType,
  type WalletDef,
  type WalletId,
} from "../core.ts";

export function TransactionDetail({
  tx,
  wallets,
  goals,
  inSheet = false,
  onBack,
  onDuplicate,
  onChanged,
  onToast,
}: {
  tx: Transaction;
  wallets: WalletDef[];
  goals: SavingsGoal[];
  inSheet?: boolean;
  onBack: () => void;
  onDuplicate: (draft: TransactionInput) => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
}) {
  const txType: TxType = tx.tx_type ?? "expense";
  const [amountRm, setAmountRm] = useState((tx.amount_sen / 100).toFixed(2));
  const [reimbRm, setReimbRm] = useState(
    (tx.reimbursed_sen ?? 0) > 0 ? ((tx.reimbursed_sen ?? 0) / 100).toFixed(2) : ""
  );
  const [merchant, setMerchant] = useState(tx.merchant);
  const [wallet, setWallet] = useState<WalletId>(tx.wallet);
  const [toWallet, setToWallet] = useState<WalletId>(
    tx.to_wallet ?? wallets.find((w) => w.id !== tx.wallet)?.id ?? tx.wallet
  );
  const [goalId, setGoalId] = useState<string | null>(tx.goal_id ?? goals[0]?.id ?? null);
  const [category, setCategory] = useState<AnyCategoryId>(tx.category);
  const [txDate, setTxDate] = useState(tx.tx_date);
  const [txTime, setTxTime] = useState(tx.tx_time);
  const [note, setNote] = useState(tx.note);
  const [saveRule, setSaveRule] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const grossSen = parseRmToSen(amountRm);
  const reimbSen = txType === "expense" && reimbRm.trim() ? parseRmToSen(reimbRm) : 0;
  const netPreviewSen = Math.max(0, grossSen - reimbSen);

  async function save() {
    if (!grossSen || !merchant.trim()) {
      setError("Enter a valid amount and description");
      return;
    }
    if (txType === "expense" && reimbSen > grossSen) {
      setError("Reimbursed amount cannot exceed the total amount");
      return;
    }
    if (txType === "transfer" && wallet === toWallet) {
      setError("Source and destination wallets must differ");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.updateTx(tx.id, {
        tx_type: txType,
        tx_date: txDate,
        tx_time: txTime,
        amount_sen: grossSen,
        reimbursed_sen: reimbSen,
        wallet,
        to_wallet: txType === "transfer" ? toWallet : null,
        goal_id: txType === "savings" ? goalId : null,
        category: txType === "transfer" ? "transfer" : txType === "savings" ? "savings" : category,
        merchant: merchant.trim(),
        note: note.trim(),
        source: tx.source,
      });
      if (txType === "expense" && saveRule && merchant.trim().length >= 2) {
        await api.createRule({ pattern: merchant.trim(), category: category as CategoryId });
        onToast("Updated + saved auto-category rule!");
      } else {
        onToast("Updated entry");
      }
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api.deleteTx(tx.id);
      onToast("Entry deleted");
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete");
    } finally {
      setBusy(false);
    }
  }

  function handleDuplicate() {
    const my = nowMY();
    onDuplicate({
      tx_type: txType,
      tx_date: my.date,
      tx_time: my.time,
      amount_sen: grossSen || tx.amount_sen,
      reimbursed_sen: 0,
      wallet,
      to_wallet: txType === "transfer" ? toWallet : null,
      goal_id: txType === "savings" ? goalId : null,
      category,
      merchant: merchant.trim() || tx.merchant,
      note: note.trim(),
      source: "manual",
    });
  }

  const badgeCls = txType === "income" ? "inc" : txType === "transfer" ? "trf" : txType === "savings" ? "sav" : "";

  return (
    <div className="stagger-in">
      {!inSheet && (
        <div className="row" style={{ marginBottom: 6 }}>
          <button className="link" onClick={onBack}>
            ‹ Back
          </button>
          <button className="link" onClick={handleDuplicate}>
            ⧉ Duplicate
          </button>
        </div>
      )}
      {error && <div className="error-box">{error}</div>}
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <span className={`tag ${badgeCls}`} style={{ textTransform: "uppercase" }}>
            {txType}
          </span>
          <span className="small">{SOURCE_LABELS[tx.source] ?? tx.source}</span>
        </div>

        <div className="big-amt-wrap">
          <span className="big-amt-prefix">RM</span>
          <input
            id="e-amt"
            className="big-amt-input"
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            value={amountRm}
            onChange={(e) => setAmountRm(e.target.value)}
          />
        </div>

        {txType === "expense" && (
          <>
            <label htmlFor="e-reimb">Split / Reimbursed by Friends (RM)</label>
            <div className="row" style={{ gap: 6 }}>
              <input
                id="e-reimb"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                placeholder="0.00"
                value={reimbRm}
                onChange={(e) => setReimbRm(e.target.value)}
              />
              <button
                type="button"
                className="btn alt sm"
                onClick={() => setReimbRm(grossSen > 0 ? (grossSen / 200).toFixed(2) : "")}
              >
                ½
              </button>
              {reimbRm && (
                <button type="button" className="btn ghost sm" onClick={() => setReimbRm("")}>
                  ×
                </button>
              )}
            </div>
            {reimbSen > 0 && (
              <div className="small" style={{ marginTop: 4, color: "var(--acc)", fontWeight: 700 }}>
                Your net spend: {rm(netPreviewSen)} (gross {rm(grossSen)})
              </div>
            )}
          </>
        )}

        <label htmlFor="e-mer">Description / Merchant</label>
        <input id="e-mer" value={merchant} onChange={(e) => setMerchant(e.target.value)} />

        <label>{txType === "transfer" ? "From Wallet" : txType === "income" ? "Received Into" : "Wallet"}</label>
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

        {txType === "transfer" && (
          <>
            <label>To Wallet</label>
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
          </>
        )}

        {txType === "savings" && goals.length > 0 && (
          <>
            <label>Savings Goal / Tabung</label>
            <div className="cat-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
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
          </>
        )}

        {(txType === "expense" || txType === "income") && (
          <>
            <label>Category</label>
            <div className="cat-grid" role="group" aria-label="Category">
              {(txType === "income" ? INCOME_CATEGORIES : CATEGORIES).map((c) => (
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
          </>
        )}

        {txType === "expense" && (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 10,
              cursor: "pointer",
              color: "var(--ink)",
            }}
          >
            <input
              type="checkbox"
              checked={saveRule}
              onChange={(e) => setSaveRule(e.target.checked)}
              style={{ width: 18, height: 18 }}
            />
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>
              Always categorize &ldquo;{merchant.trim().slice(0, 24) || "this merchant"}&rdquo; as{" "}
              {catOf(category, "expense").icon} {catOf(category, "expense").name}
            </span>
          </label>
        )}

        <div className="grid2">
          <div>
            <label htmlFor="e-date">Date</label>
            <input id="e-date" type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="e-time">Time</label>
            <input id="e-time" type="time" value={txTime} onChange={(e) => setTxTime(e.target.value)} />
          </div>
        </div>
        <label htmlFor="e-note">Note</label>
        <input id="e-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" />
      </div>

      <div className="card tight">
        <div className="row">
          <span className="small">Security &amp; Audit</span>
          <span className="status-ok">🔒 AES-256-GCM</span>
        </div>
        <div className="small" style={{ marginTop: 4 }}>
          Audit ID: <code>{tx.audit_id}</code>
        </div>
      </div>

      <div className="sheet-sticky-foot">
        <button className="btn" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save Changes"}
        </button>
        {!confirmDelete ? (
          <button className="btn danger" style={{ marginTop: 8 }} disabled={busy} onClick={() => setConfirmDelete(true)}>
            Delete Entry
          </button>
        ) : (
          <div className="confirm-inline" style={{ marginTop: 8 }}>
            <span>Delete permanently?</span>
            <div className="row-start" style={{ gap: 6 }}>
              <button className="btn ghost sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button className="btn danger sm" disabled={busy} onClick={() => void remove()}>
                Yes, Delete
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
