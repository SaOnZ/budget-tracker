import { useState } from "react";
import { api, ApiError } from "../api.ts";
import {
  CATEGORIES,
  SOURCE_LABELS,
  parseRmToSen,
  type CategoryId,
  type Transaction,
  type WalletDef,
  type WalletId,
} from "../core.ts";

export function TransactionDetail({
  tx,
  wallets,
  onBack,
  onChanged,
  onToast,
}: {
  tx: Transaction;
  wallets: WalletDef[];
  onBack: () => void;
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

  return (
    <div>
      <button className="link" onClick={onBack}>
        ‹ Home
      </button>
      <h1 style={{ margin: "8px 0 8px" }}>Edit Transaction</h1>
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
        <label htmlFor="e-cat">Category</label>
        <select id="e-cat" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)}>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon} {c.name}
            </option>
          ))}
        </select>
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

      <button className="btn" disabled={busy} onClick={save}>
        Save Changes
      </button>
      <button className="btn danger" disabled={busy} onClick={remove}>
        Delete Transaction
      </button>
    </div>
  );
}
