import { useState, type ChangeEvent } from "react";
import { api, ApiError } from "../api.ts";
import {
  CATEGORIES,
  nowMY,
  parseRmToSen,
  type CategoryId,
  type SourceId,
  type TransactionInput,
  type WalletDef,
  type WalletId,
} from "../core.ts";
import { compressImageToDataUrl } from "../photo.ts";

type Mode = "hub" | "receipt" | "text" | "manual" | "shortcut" | "busy" | "confirm";

export function Add({
  initialMode = "hub",
  wallets,
  onCancel,
  onSaved,
  onToast,
}: {
  initialMode?: "hub" | "receipt" | "text" | "manual";
  wallets: WalletDef[];
  onCancel: () => void;
  onSaved: (txDate: string) => void;
  onToast: (msg: string) => void;
}) {
  const now = nowMY();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [error, setError] = useState("");
  const [textInput, setTextInput] = useState("");
  const [imageData, setImageData] = useState<string | null>(null);
  const [provider, setProvider] = useState("");
  const [saving, setSaving] = useState(false);

  const [amountRm, setAmountRm] = useState("");
  const [merchant, setMerchant] = useState("");
  const [wallet, setWallet] = useState<WalletId>("mae");
  const [category, setCategory] = useState<CategoryId>("food");
  const [txDate, setTxDate] = useState(now.date);
  const [txTime, setTxTime] = useState(now.time);
  const [note, setNote] = useState("");
  const [source, setSource] = useState<SourceId>("manual");

  function applyDraft(d: TransactionInput, prov: string) {
    setAmountRm((d.amount_sen / 100).toFixed(2));
    setMerchant(d.merchant);
    setWallet(d.wallet);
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
      const res = await api.aiExtract(payload);
      applyDraft(res.draft, res.provider);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "AI extraction failed");
      setMode(payload.image ? "receipt" : "text");
    }
  }

  async function save() {
    const amount_sen = parseRmToSen(amountRm);
    if (amount_sen <= 0) {
      setError("Enter a valid RM amount");
      return;
    }
    if (!merchant.trim()) {
      setError("Enter a merchant or description");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.createTx({
        tx_date: txDate,
        tx_time: txTime,
        amount_sen,
        wallet,
        category,
        merchant: merchant.trim(),
        note: note.trim(),
        source,
      });
      onToast(`Saved RM ${(amount_sen / 100).toFixed(2)}`);
      onSaved(txDate);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save spending");
    } finally {
      setSaving(false);
    }
  }

  const walletPicker = (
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
  );

  const txForm = (
    <>
      <div className="card">
        <label htmlFor="f-amt" style={{ marginTop: 0 }}>
          Amount (RM)
        </label>
        <input
          id="f-amt"
          type="number"
          step="0.01"
          min="0.01"
          inputMode="decimal"
          placeholder="0.00"
          value={amountRm}
          onChange={(e) => setAmountRm(e.target.value)}
        />
        <label htmlFor="f-mer">Merchant / Description</label>
        <input
          id="f-mer"
          value={merchant}
          onChange={(e) => setMerchant(e.target.value)}
          placeholder="e.g. Nasi Lemak, Petronas"
        />
        <label>Wallet</label>
        {walletPicker}
        <label htmlFor="f-cat">Category</label>
        <select id="f-cat" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)}>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon} {c.name}
            </option>
          ))}
        </select>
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
      <button className="btn" disabled={saving} onClick={save}>
        {saving ? "Saving…" : "Save Spending"}
      </button>
    </>
  );

  if (mode === "busy") {
    return (
      <div style={{ paddingTop: 110, textAlign: "center" }}>
        <div className="spinner" />
        <h2 style={{ textTransform: "none", fontSize: 18, color: "var(--ink)", margin: "0 0 6px" }}>
          AI Extracting Details…
        </h2>
        <p className="sub">Parsing RM amount, merchant, wallet &amp; category safely.</p>
      </div>
    );
  }

  if (mode === "hub") {
    return (
      <div>
        <button className="link" onClick={onCancel}>
          ‹ Home
        </button>
        <h1 style={{ margin: "8px 0 4px" }}>Log Spending</h1>
        <p className="sub" style={{ marginBottom: 14 }}>
          Choose how you want to record this expense.
        </p>
        <div className="grid2">
          <button className="card method" onClick={() => setMode("receipt")}>
            <span>📸</span>
            <b>Screenshot AI</b>
            <small>DuitNow QR / receipt</small>
          </button>
          <button className="card method" onClick={() => setMode("text")}>
            <span>💬</span>
            <b>Text / Voice AI</b>
            <small>Type naturally in BM/EN</small>
          </button>
          <button
            className="card method"
            onClick={() => {
              setSource("manual");
              setProvider("");
              setMode("manual");
            }}
          >
            <span>✏️</span>
            <b>Manual Entry</b>
            <small>Direct quick form</small>
          </button>
          <button className="card method" onClick={() => setMode("shortcut")}>
            <span>⚡</span>
            <b>iPhone Shortcuts</b>
            <small>Apple Pay &amp; Share Sheet</small>
          </button>
        </div>
      </div>
    );
  }

  if (mode === "receipt") {
    return (
      <div>
        <button className="link" onClick={() => setMode("hub")}>
          ‹ Back
        </button>
        <h1 style={{ margin: "8px 0 4px" }}>Screenshot / Receipt AI</h1>
        <p className="sub" style={{ marginBottom: 12 }}>
          Upload a MAE / TNG / RHB / Bank Islam DuitNow receipt or any bank/e-wallet receipt.
        </p>
        {error && <div className="error-box">{error}</div>}
        <div className="preview-box">
          {imageData ? (
            <img src={imageData} alt="Selected receipt" />
          ) : (
            <>
              <div style={{ fontSize: 36 }}>🧾</div>
              <div className="small">Image is compressed on your device before sending.</div>
            </>
          )}
        </div>
        <label className="btn alt" htmlFor="slip-file" style={{ marginTop: 0 }}>
          {imageData ? "Choose Different Image" : "Take or Choose Photo"}
        </label>
        <input id="slip-file" type="file" accept="image/*" style={{ display: "none" }} onChange={onPickFile} />
        <label htmlFor="slip-note">Extra hint (optional)</label>
        <input
          id="slip-note"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder="e.g. paid with RHB Bank"
        />
        {imageData && (
          <button className="btn" onClick={() => runExtract({ image: imageData, text: textInput })}>
            Extract Expense Details
          </button>
        )}
      </div>
    );
  }

  if (mode === "text") {
    return (
      <div>
        <button className="link" onClick={() => setMode("hub")}>
          ‹ Back
        </button>
        <h1 style={{ margin: "8px 0 4px" }}>Quick Text / Voice AI</h1>
        <p className="sub" style={{ marginBottom: 10 }}>
          Type or dictate in English or Bahasa Melayu.
        </p>
        {error && <div className="error-box">{error}</div>}
        <div className="card">
          <label htmlFor="ai-text" style={{ marginTop: 0 }}>
            What did you spend on?
          </label>
          <textarea
            id="ai-text"
            rows={3}
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="e.g. beli nasi campur RM 12.50 pakai MAE"
          />
          <div className="small" style={{ margin: "10px 0 6px", fontWeight: 700 }}>
            Try an example:
          </div>
          <div className="chips">
            {[
              "beli nasi campur RM 12.50 pakai MAE",
              "isi minyak Petron RM 50 rhb bank",
              "topup toll RM 30 tng",
              "kopi ais RM 11.90 bank islam",
            ].map((ex) => (
              <button key={ex} type="button" className="chip" onClick={() => setTextInput(ex)}>
                {ex.slice(0, 26)}…
              </button>
            ))}
          </div>
        </div>
        <button
          className="btn"
          disabled={!textInput.trim()}
          onClick={() => runExtract({ text: textInput })}
        >
          Parse with AI
        </button>
      </div>
    );
  }

  if (mode === "shortcut") {
    return (
      <div>
        <button className="link" onClick={() => setMode("hub")}>
          ‹ Back
        </button>
        <h1 style={{ margin: "8px 0 4px" }}>iPhone Shortcuts Setup</h1>
        <div className="card tight">
          <b>1. Apple Pay Auto-Log</b>
          <p className="small" style={{ marginTop: 4 }}>
            Shortcuts → Automation → Transaction → Run Immediately → POST JSON to{" "}
            <code>/api/webhook/apple-pay</code> using a <b>webhook_write</b> token created in Setup.
          </p>
        </div>
        <div className="card tight">
          <b>2. DuitNow Screenshot Share Sheet</b>
          <p className="small" style={{ marginTop: 4 }}>
            Share any MAE / TNG / RHB / Bank Islam payment screenshot to your shortcut → Base64 encode → POST to{" "}
            <code>/api/webhook/receipt</code>.
          </p>
        </div>
        <div className="card tight">
          <b>3. Gmail Bank Alert Sync</b>
          <p className="small" style={{ marginTop: 4 }}>
            Paste <code>docs/GMAIL_APPS_SCRIPT.js</code> into Google Apps Script to forward online card &amp; subscription alerts to{" "}
            <code>/api/webhook/email</code>.
          </p>
        </div>
        <button className="btn alt" onClick={onCancel}>
          Back to Home
        </button>
      </div>
    );
  }

  return (
    <div>
      <button className="link" onClick={() => setMode("hub")}>
        ‹ {mode === "confirm" ? "Discard" : "Back"}
      </button>
      <h1 style={{ margin: "8px 0 4px" }}>{mode === "confirm" ? "Review & Confirm" : "Manual Entry"}</h1>
      {mode === "confirm" && (
        <div className="notice">
          Extracted via <b>{provider}</b> — check amount, wallet &amp; category before saving.
        </div>
      )}
      {error && <div className="error-box">{error}</div>}
      {txForm}
    </div>
  );
}
