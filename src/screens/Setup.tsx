import { startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import {
  api,
  ApiError,
  type ApiTokenItem,
  type PasskeyItem,
  type SettingsData,
} from "../api.ts";
import { WALLETS, rm } from "../core.ts";

export function Setup({
  settings,
  onSettingsChanged,
  onLogout,
  onToast,
}: {
  settings: SettingsData;
  onSettingsChanged: (s: SettingsData) => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}) {
  const [limitRm, setLimitRm] = useState(String(Math.round(settings.monthly_budget_sen / 100)));
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [tokLabel, setTokLabel] = useState("iPhone Shortcuts");
  const [tokScope, setTokScope] = useState<ApiTokenItem["scope"]>("webhook_write");
  const [newToken, setNewToken] = useState<string | null>(null);
  const [passkeyLabel, setPasskeyLabel] = useState("My iPhone");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refreshSecurity() {
    try {
      const [pk, tk] = await Promise.all([api.passkeyList(), api.listTokens()]);
      setPasskeys(pk);
      setTokens(tk);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void refreshSecurity();
  }, []);

  async function saveBudget() {
    const sen = Math.round(Number(limitRm) * 100);
    if (!Number.isInteger(sen) || sen < 10_000) {
      setError("Monthly limit must be at least RM 100");
      return;
    }
    setError("");
    try {
      const updated = await api.saveSettings({ monthly_budget_sen: sen });
      onSettingsChanged(updated);
      onToast(`Limit saved: ${rm(sen)}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save limit");
    }
  }

  async function toggleAiConfirm() {
    try {
      const updated = await api.saveSettings({ ai_confirm_write: !settings.ai_confirm_write });
      onSettingsChanged(updated);
      onToast(updated.ai_confirm_write ? "AI confirm-before-write ON" : "AI auto-write ON");
    } catch {
      onToast("Could not update setting");
    }
  }

  async function addPasskey() {
    setBusy(true);
    setError("");
    try {
      const { challengeId, options } = await api.passkeyRegisterOptions();
      const response = await startRegistration({ optionsJSON: options });
      await api.passkeyRegisterVerify(challengeId, response, passkeyLabel.trim() || "Passkey");
      onToast("Passkey registered!");
      await refreshSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Passkey registration failed");
    } finally {
      setBusy(false);
    }
  }

  async function removePasskey(id: string) {
    try {
      await api.passkeyDelete(id);
      onToast("Passkey removed");
      await refreshSecurity();
    } catch {
      onToast("Could not remove passkey");
    }
  }

  async function createToken() {
    setBusy(true);
    setError("");
    try {
      const created = await api.createToken(tokLabel, tokScope);
      setNewToken(created.token);
      onToast("Token created — copy it now!");
      await refreshSecurity();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create token");
    } finally {
      setBusy(false);
    }
  }

  async function revokeToken(id: string) {
    try {
      await api.revokeToken(id);
      onToast("Token revoked");
      await refreshSecurity();
    } catch {
      onToast("Could not revoke token");
    }
  }

  function copy(text: string) {
    void navigator.clipboard?.writeText(text);
    onToast("Copied to clipboard");
  }

  return (
    <div>
      <h1 style={{ marginBottom: 12 }}>Setup &amp; Security</h1>
      {error && <div className="error-box">{error}</div>}

      <div className="card">
        <label htmlFor="b-limit" style={{ marginTop: 0 }}>
          Monthly Spending Limit (RM)
        </label>
        <div className="row">
          <input
            id="b-limit"
            type="number"
            step="50"
            min="100"
            value={limitRm}
            onChange={(e) => setLimitRm(e.target.value)}
          />
          <button className="btn sm" onClick={() => void saveBudget()}>
            Save
          </button>
        </div>
      </div>

      <h2>Active Wallets (Spending v1)</h2>
      <div className="card tight">
        <div className="chips">
          {WALLETS.filter((w) => w.primary).map((w) => (
            <span key={w.id} className="chip">
              <span className="wdot" style={{ background: w.color }} />
              {w.name}
            </span>
          ))}
        </div>
      </div>

      <h2>Passkeys (Face ID / Touch ID)</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <input
            value={passkeyLabel}
            onChange={(e) => setPasskeyLabel(e.target.value)}
            placeholder="Device label"
          />
          <button className="btn sm" disabled={busy} onClick={() => void addPasskey()}>
            + Add
          </button>
        </div>
        {passkeys.length === 0 ? (
          <div className="small">No passkeys yet. Add one to unlock with Face ID / Touch ID.</div>
        ) : (
          passkeys.map((p) => (
            <div key={p.id} className="row small" style={{ marginTop: 6 }}>
              <span>🔐 {p.label}</span>
              <button className="link" onClick={() => void removePasskey(p.id)}>
                Remove
              </button>
            </div>
          ))
        )}
      </div>

      <h2>Webhook &amp; MCP Tokens</h2>
      <div className="card">
        <label htmlFor="tok-label" style={{ marginTop: 0 }}>
          Label
        </label>
        <input id="tok-label" value={tokLabel} onChange={(e) => setTokLabel(e.target.value)} />
        <label htmlFor="tok-scope">Permission Scope</label>
        <select
          id="tok-scope"
          value={tokScope}
          onChange={(e) => setTokScope(e.target.value as ApiTokenItem["scope"])}
        >
          <option value="webhook_write">webhook_write (iPhone Shortcuts / Gmail — write only)</option>
          <option value="mcp_read">mcp_read (AI MCP — read only)</option>
          <option value="mcp_readwrite">mcp_readwrite (AI MCP — read &amp; log)</option>
        </select>
        <button className="btn alt" disabled={busy} onClick={() => void createToken()}>
          Generate Scoped Token
        </button>

        {newToken && (
          <div className="notice" style={{ marginTop: 10 }}>
            <b>Copy now (shown only once):</b>
            <div className="code">{newToken}</div>
            <button className="btn sm" style={{ marginTop: 6 }} onClick={() => copy(newToken)}>
              Copy Token
            </button>
          </div>
        )}

        {tokens.map((t) => (
          <div
            key={t.id}
            className="row small"
            style={{ marginTop: 8, opacity: t.revoked_at ? 0.5 : 1 }}
          >
            <div>
              <b>{t.label}</b> • <code>{t.prefix}…</code>
              <div className="small">{t.scope}{t.revoked_at ? " • revoked" : ""}</div>
            </div>
            {!t.revoked_at && (
              <button className="link" onClick={() => void revokeToken(t.id)}>
                Revoke
              </button>
            )}
          </div>
        ))}
      </div>

      <h2>Integration Endpoints</h2>
      <div className="card tight">
        <details>
          <summary>
            <span>⚡ Apple Pay, DuitNow AI &amp; Gmail Webhooks</span>
            <span className="small">View</span>
          </summary>
          <div className="small">
            Apple Pay: <code>POST /api/webhook/apple-pay</code>
            <br />
            DuitNow / Receipt: <code>POST /api/webhook/receipt</code>
            <br />
            Gmail Alert: <code>POST /api/webhook/email</code>
            <br />
            Remote MCP: <code>POST /mcp</code>
          </div>
        </details>
      </div>

      <h2>Security &amp; Export</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <div>
            <b>D1 Field Encryption</b>
            <div className="small">merchant &amp; notes</div>
          </div>
          <span className="status-ok">🔒 AES-256-GCM</span>
        </div>
        <div className="row" style={{ marginBottom: 10 }}>
          <div>
            <b>AI Confirm Before Write</b>
            <div className="small">Ask before AI saves transactions</div>
          </div>
          <button
            className={`toggle ${settings.ai_confirm_write ? "on" : ""}`}
            aria-label="Toggle AI confirm before write"
            onClick={() => void toggleAiConfirm()}
          >
            <i />
          </button>
        </div>
        <div className="quick-row">
          <a className="btn ghost sm" href="/api/export?format=csv" download style={{ width: "100%", textDecoration: "none" }}>
            ⬇ CSV
          </a>
          <a className="btn ghost sm" href="/api/export?format=json" download style={{ width: "100%", textDecoration: "none" }}>
            ⬇ JSON
          </a>
        </div>
        <button className="btn danger" style={{ marginTop: 12 }} onClick={onLogout}>
          Sign Out
        </button>
      </div>
    </div>
  );
}
