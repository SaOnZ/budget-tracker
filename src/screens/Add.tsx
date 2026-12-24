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
import { enqueueOfflineTx } from "../offline.ts";

type Mode = "hub" | "receipt" | "text" | "manual" | "shortcut" | "busy" | "confirm";

export function Add({
  initialMode = "hub",
  initialDraft = null,
  wallets,
  onCancel,
  onSaved,
  onToast,
}: {
  initialMode?: "hub" | "receipt" | "text" | "manual" | "confirm";
  initialDraft?: TransactionInput | null;
  wallets: WalletDef[];
  onCancel: () => void;
  onSaved: (txDate: string, keepOpen?: boolean) => void;
  onToast: (msg: string) => void;
}) {
  const now = nowMY();
  const enteredDirectly = initialMode !== "hub";
  const [mode, setMode] = useState<Mode>(initialDraft ? "confirm" : initialMode);
  const [error, setError] = useState("");
  const [textInput, setTextInput] = useState("");
  const [imageData, setImageData] = useState<string | null>(null);
  const [provider, setProvider] = useState(initialDraft ? "prefilled" : "");
  const [saving, setSaving] = useState(false);

  const [amountRm, setAmountRm] = useState(
    initialDraft ? (initialDraft.amount_sen / 100).toFixed(2) : ""
  );
  const [merchant, setMerchant] = useState(initialDraft?.merchant ?? "");
  const [wallet, setWallet] = useState<WalletId>(initialDraft?.wallet ?? wallets[0]?.id ?? "mae");
  const [category, setCategory] = useState<CategoryId>(initialDraft?.category ?? "food");
  const [txDate, setTxDate] = useState(initialDraft?.tx_date ?? now.date);
  const [txTime, setTxTime] = useState(initialDraft?.tx_time ?? now.time);
  const [note, setNote] = useState(initialDraft?.note ?? "");
  const [source, setSource] = useState<SourceId>(initialDraft?.source ?? "manual");

  function resetFormForNext() {
    const fresh = nowMY();
    setAmountRm("");
    setMerchant("");
    setNote("");
    setTextInput("");
    setImageData(null);
    setProvider("");
    setTxDate(fresh.date);
    setTxTime(fresh.time);
    setError("");
    setMode("hub");
  }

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
    if (!merchant.trim()) {
      setError("Enter a merchant or description");
      return;
    }
    setSaving(true);
    setError("");
    const payload: TransactionInput = {
      tx_date: txDate,
      tx_time: txTime,
      amount_sen,
      reimbursed_sen: 0,
      wallet,
      category,
      merchant: merchant.trim(),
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
      onToast(`Saved RM ${(amount_sen / 100).toFixed(2)}`);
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

  const goBack = () => {
    setError("");
    if (mode === "confirm" || mode === "hub") {
      onCancel();
      return;
    }
    if (enteredDirectly) onCancel();
    else setMode("hub");
  };

  const backLabel = mode === "confirm" ? "Discard" : enteredDirectly ? "Back" : "Options";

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

  const categoryPicker = (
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
        <div className="amt-presets">
          {[5, 10, 20, 50].map((v) => (
            <button key={v} type="button" onClick={() => addPreset(v)}>
              +RM{v}
            </button>
          ))}
        </div>

        <label htmlFor="f-mer">Merchant / Description</label>
        <input
          id="f-mer"
          value={merchant}
          onChange={(e) => setMerchant(e.target.value)}
          placeholder="e.g. Nasi Lemak, Petronas"
        />

        <label>Wallet</label>
        {walletPicker}

        <label>Category</label>
        {categoryPicker}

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
      <button className="btn" disabled={saving} onClick={() => void save(false)}>
        {saving ? "Saving…" : "Save Spending"}
      </button>
      <button className="btn alt" disabled={saving} onClick={() => void save(true)}>
        Save &amp; Add Another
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
            <small>Auto-track &amp; Share Sheet</small>
          </button>
        </div>
      </div>
    );
  }

  if (mode === "receipt") {
    return (
      <div>
        <button className="link" onClick={goBack}>
          ‹ {backLabel}
        </button>
        <h1 style={{ margin: "8px 0 4px" }}>Screenshot / Receipt AI</h1>
        <p className="sub" style={{ marginBottom: 12 }}>
          Upload a MAE / TNG / RHB / Bank Islam DuitNow receipt or any bank/e-wallet receipt.
        </p>
        {error && (
          <div className="error-box">
            <div>{error}</div>
            <button
              className="btn ghost sm"
              style={{ marginTop: 8 }}
              onClick={() => {
                setError("");
                setSource("manual");
                if (textInput.trim()) setMerchant(textInput.trim());
                setMode("manual");
              }}
            >
              Fill Manually Instead
            </button>
          </div>
        )}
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
          <button className="btn" onClick={() => void runExtract({ image: imageData, text: textInput })}>
            Extract Expense Details
          </button>
        )}
      </div>
    );
  }

  if (mode === "text") {
    return (
      <div>
        <button className="link" onClick={goBack}>
          ‹ {backLabel}
        </button>
        <h1 style={{ margin: "8px 0 4px" }}>Quick Text / Voice AI</h1>
        <p className="sub" style={{ marginBottom: 10 }}>
          Type or dictate in English or Bahasa Melayu.
        </p>
        {error && (
          <div className="error-box">
            <div>{error}</div>
            <button
              className="btn ghost sm"
              style={{ marginTop: 8 }}
              onClick={() => {
                setError("");
                setSource("manual");
                if (textInput.trim()) setMerchant(textInput.trim());
                setMode("manual");
              }}
            >
              Fill Manually Instead
            </button>
          </div>
        )}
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
          onClick={() => void runExtract({ text: textInput })}
        >
          Parse with AI
        </button>
      </div>
    );
  }

  if (mode === "shortcut") {
    return (
      <div>
        <button className="link" onClick={goBack}>
          ‹ {backLabel}
        </button>
        <h1 style={{ margin: "8px 0 4px" }}>iPhone Auto-Tracking</h1>
        <div className="card tight">
          <b>1. Bank Push Alerts (Hands-Free!)</b>
          <p className="small" style={{ marginTop: 4 }}>
            Shortcuts → Automation → Notification → pick MAE, BIMB Mobile, TNG eWallet, RHB Mobile → Run{" "}
            <b>DuitLog - Bank Notification Helper</b> with <code>Input: Notification</code>.
          </p>
        </div>
        <div className="card tight">
          <b>2. Apple Pay Tap</b>
          <p className="small" style={{ marginTop: 4 }}>
            Shortcuts → Automation → Transaction → Any Card → Run <b>DuitLog - Apple Pay Helper</b> with{" "}
            <code>Input: Transaction</code>.
          </p>
        </div>
        <div className="card tight">
          <b>3. DuitNow Screenshot Share Sheet</b>
          <p className="small" style={{ marginTop: 4 }}>
            Share any payment receipt screenshot → tap <b>DuitLog - DuitNow Screenshot</b>.
          </p>
        </div>
        <div className="card tight">
          <b>4. Siri / Voice Log</b>
          <p className="small" style={{ marginTop: 4 }}>
            Say &ldquo;Hey Siri, DuitLog Voice Log&rdquo; to dictate an expense anytime.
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
      <button className="link" onClick={goBack}>
        ‹ {backLabel}
      </button>
      <h1 style={{ margin: "8px 0 4px" }}>{mode === "confirm" ? "Review & Confirm" : "Manual Entry"}</h1>
      {mode === "confirm" && provider && (
        <div className="notice">
          {provider === "prefilled"
            ? "Pre-filled draft — tweak anything below before saving."
            : (
              <>
                Extracted via <b>{provider}</b> — check amount, wallet &amp; category before saving.
              </>
            )}
        </div>
      )}
      {error && <div className="error-box">{error}</div>}
      {txForm}
    </div>
  );
}
