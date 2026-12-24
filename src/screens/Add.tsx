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
  initialDraft = null,
  wallets,
  inSheet = false,
  onCancel,
  onSaved,
  onToast,
}: {
  initialMode?: "hub" | "receipt" | "text" | "manual" | "confirm";
  initialDraft?: TransactionInput | null;
  wallets: WalletDef[];
  inSheet?: boolean;
  onCancel: () => void;
  onSaved: (txDate: string, keepOpen?: boolean) => void;
  onToast: (msg: string) => void;
}) {
  const now = nowMY();
  const normalizedInitial: Mode = initialDraft
    ? "confirm"
    : initialMode === "hub"
    ? "manual"
    : initialMode;
  const [mode, setMode] = useState<Mode>(normalizedInitial);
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
    setMode("manual");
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

  const segIdx = SEG_MODES.findIndex((m) => m.id === mode);
  const showSegBar = mode !== "busy" && mode !== "confirm";

  const modeBar = showSegBar && (
    <div
      className="seg-slide"
      style={{ gridTemplateColumns: `repeat(${SEG_MODES.length}, 1fr)`, marginBottom: 12 }}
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
  );

  const txForm = (
    <div className="stagger-in">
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
    </div>
  );

  return (
    <div>
      {!inSheet && (
        <button className="link" onClick={onCancel}>
          ‹ Home
        </button>
      )}
      {modeBar}

      {mode === "busy" && (
        <div style={{ padding: "56px 0", textAlign: "center" }}>
          <div className="spinner" />
          <h2 style={{ textTransform: "none", fontSize: 18, color: "var(--ink)", margin: "0 0 6px" }}>
            AI Extracting Details…
          </h2>
          <p className="sub">Parsing RM amount, merchant, wallet &amp; category safely.</p>
        </div>
      )}

      {mode === "receipt" && (
        <div className="stagger-in">
          <p className="sub" style={{ marginBottom: 10 }}>
            Upload a MAE / TNG / RHB / Bank Islam DuitNow receipt or store receipt.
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
                <div className="small">Compressed on your device before sending.</div>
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
      )}

      {mode === "text" && (
        <div className="stagger-in">
          <p className="sub" style={{ marginBottom: 10 }}>
            Type or dictate naturally in English or Bahasa Melayu.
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
            <div className="scroll-chips" style={{ marginTop: 8 }}>
              {[
                "beli nasi campur RM 12.50 pakai MAE",
                "isi minyak Petron RM 50 rhb bank",
                "topup toll RM 30 tng",
                "kopi ais RM 11.90 bank islam",
              ].map((ex) => (
                <button key={ex} type="button" className="chip" onClick={() => setTextInput(ex)}>
                  {ex.slice(0, 22)}…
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
            <b>2. Bank Push Alerts (Hands-Free!)</b>
            <p className="small" style={{ marginTop: 4 }}>
              Automation → Notification (MAE, BIMB, TNG, RHB) → Run <b>DuitLog - Bank Notification Helper</b> with{" "}
              <code>Input: Notification</code>.
            </p>
          </div>
          <div className="card tight">
            <b>3. Apple Pay Tap</b>
            <p className="small" style={{ marginTop: 4 }}>
              Automation → Transaction → Run <b>DuitLog - Apple Pay Helper</b> with <code>Input: Transaction</code>.
            </p>
          </div>
          <div className="card tight">
            <b>4. Share Receipt &amp; Siri Voice</b>
            <p className="small" style={{ marginTop: 4 }}>
              Share any screenshot → <b>DuitLog - DuitNow Screenshot</b>, or say &ldquo;Hey Siri, DuitLog Voice Log&rdquo;.
            </p>
          </div>
          <button className="btn alt" onClick={onCancel}>
            Done
          </button>
        </div>
      )}

      {(mode === "manual" || mode === "confirm") && (
        <>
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
        </>
      )}
    </div>
  );
}
