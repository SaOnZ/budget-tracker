import { useState } from "react";
import { api, ApiError } from "../api.ts";
import {
  CATEGORIES,
  SOURCE_LABELS,
  nowMY,
  parseRmToSen,
  type CategoryId,
  type Transaction,
  type TransactionInput,
  type WalletDef,
  type WalletId,
} from "../core.ts";

export function TransactionDetail({
  tx,
  wallets,
  onBack,
  onDuplicate,
  onChanged,
  onToast,
}: {
  tx: Transaction;
  wallets: WalletDef[];
  onBack: () => void;
  onDuplicate: (draft: TransactionInput) => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
}) {
  const [amountRm, setAmountRm] = useState((tx.amount_sen / 100).toFixed(2));
  const [merchant, setMerchant] = useState(tx.merchant);
  const [wallet, setWallet] = useState<WalletId>(tx.wallet);
  const [category, setCategory] = useState<CategoryId>(tx.category);
  const [txDate, setTxDate] = useState(tx.tx_date);
  const [txTime, setTxTime] = useState(tx.tx_time);
  const [note, setNote] = useState(tx.note);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    const amount_sen = parseRmToSen(amountRm);
    if (!amount_sen || !merchant.trim()) {
      setError("Enter a valid amount and merchant");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.updateTx(tx.id, {
        tx_date: txDate,
        tx_time: txTime,
        amount_sen,
        wallet,
        category,
        merchant: merchant.trim(),
        note: note.trim(),
        source: tx.source,
      });
      onToast("Updated transaction");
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
      amount_sen: parseRmToSen(amountRm) || tx.amount_sen,
      wallet,
      category,
      merchant: merchant.trim() || tx.merchant,
      note: note.trim(),
      source: "manual",
    });
  }

  return (
    <div>
      <div className="row" style={{ marginBottom: 6 }}>
        <button className="link" onClick={onBack}>
          ‹ Back
        </button>
        <button className="link" onClick={handleDuplicate}>
          ⧉ Duplicate
        </button>
      </div>
      <h1 style={{ margin: "2px 0 8px" }}>Edit Transaction</h1>
      {error && <div className="error-box">{error}</div>}
      <div className="card">
        <label htmlFor="e-amt" style={{ marginTop: 0 }}>
          Amount (RM)
        </label>
        <input
          id="e-amt"
          type="number"
          step="0.01"
          min="0.01"
          inputMode="decimal"
          value={amountRm}
          onChange={(e) => setAmountRm(e.target.value)}
        />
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
