import { useState } from "react";
import { api, ApiError } from "../api.ts";
import {
  CATEGORIES,
  SOURCE_LABELS,
  catOf,
  nowMY,
  parseRmToSen,
  rm,
  type CategoryId,
  type Transaction,
  type TransactionInput,
  type WalletDef,
  type WalletId,
} from "../core.ts";

export function TransactionDetail({
  tx,
  wallets,
  inSheet = false,
  onBack,
  onDuplicate,
  onChanged,
  onToast,
}: {
  tx: Transaction;
  wallets: WalletDef[];
  inSheet?: boolean;
  onBack: () => void;
  onDuplicate: (draft: TransactionInput) => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
}) {
  const [amountRm, setAmountRm] = useState((tx.amount_sen / 100).toFixed(2));
  const [reimbRm, setReimbRm] = useState(
    (tx.reimbursed_sen ?? 0) > 0 ? ((tx.reimbursed_sen ?? 0) / 100).toFixed(2) : ""
  );
  const [merchant, setMerchant] = useState(tx.merchant);
  const [wallet, setWallet] = useState<WalletId>(tx.wallet);
  const [category, setCategory] = useState<CategoryId>(tx.category);
  const [txDate, setTxDate] = useState(tx.tx_date);
  const [txTime, setTxTime] = useState(tx.tx_time);
  const [note, setNote] = useState(tx.note);
  const [saveRule, setSaveRule] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const grossSen = parseRmToSen(amountRm);
  const reimbSen = reimbRm.trim() ? parseRmToSen(reimbRm) : 0;
  const netPreviewSen = Math.max(0, grossSen - reimbSen);

  async function save() {
    if (!grossSen || !merchant.trim()) {
      setError("Enter a valid amount and merchant");
      return;
    }
    if (reimbSen > grossSen) {
      setError("Reimbursed amount cannot exceed the total amount");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.updateTx(tx.id, {
        tx_date: txDate,
        tx_time: txTime,
        amount_sen: grossSen,
        reimbursed_sen: reimbSen,
        wallet,
        category,
        merchant: merchant.trim(),
        note: note.trim(),
        source: tx.source,
      });
      if (saveRule && merchant.trim().length >= 2) {
        await api.createRule({ pattern: merchant.trim(), category });
        onToast("Updated + saved auto-category rule!");
      } else {
        onToast("Updated transaction");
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
      onToast("Transaction deleted");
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
      tx_date: my.date,
      tx_time: my.time,
      amount_sen: grossSen || tx.amount_sen,
      reimbursed_sen: 0,
      wallet,
      category,
      merchant: merchant.trim() || tx.merchant,
      note: note.trim(),
      source: "manual",
    });
  }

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

        <label htmlFor="e-mer">Merchant</label>
        <input id="e-mer" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
        <label>Wallet</label>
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
            {catOf(category).icon} {catOf(category).name}
          </span>
        </label>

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
          Source: <b>{SOURCE_LABELS[tx.source] ?? tx.source}</b> • Audit ID: <code>{tx.audit_id}</code>
        </div>
      </div>

      <button className="btn" disabled={busy} onClick={() => void save()}>
        {busy ? "Saving…" : "Save Changes"}
      </button>

      {!confirmDelete ? (
        <button className="btn danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
          Delete Transaction
        </button>
      ) : (
        <div className="confirm-inline">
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
  );
}
