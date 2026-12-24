import { startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import {
  api,
  ApiError,
  type ApiTokenItem,
  type AuditItem,
  type PasskeyItem,
  type SettingsData,
} from "../api.ts";
import {
  WALLET_COLORS,
  WALLET_KIND_LABELS,
  rm,
  type WalletDef,
  type WalletKind,
} from "../core.ts";

const WALLET_PRESETS: Array<{ name: string; short: string; kind: WalletKind; color: string }> = [
  { name: "CIMB Bank", short: "CIMB", kind: "bank", color: "#be123c" },
  { name: "GXBank", short: "GXBank", kind: "bank", color: "#7c3aed" },
  { name: "Public Bank", short: "PBB", kind: "bank", color: "#ea580c" },
  { name: "Hong Leong", short: "HLB", kind: "bank", color: "#2563eb" },
  { name: "GrabPay", short: "GrabPay", kind: "ewallet", color: "#16a34a" },
  { name: "ShopeePay", short: "SPay", kind: "ewallet", color: "#ea580c" },
  { name: "Boost", short: "Boost", kind: "ewallet", color: "#db2777" },
];

export function Setup({
  settings,
  wallets,
  onSettingsChanged,
  onWalletsChanged,
  onLogout,
  onToast,
}: {
  settings: SettingsData;
  wallets: WalletDef[];
  onSettingsChanged: (s: SettingsData) => void;
  onWalletsChanged: () => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}) {
  const [limitRm, setLimitRm] = useState(String(Math.round(settings.monthly_budget_sen / 100)));
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [tokLabel, setTokLabel] = useState("iPhone Shortcuts");
  const [tokScope, setTokScope] = useState<ApiTokenItem["scope"]>("webhook_write");
  const [newToken, setNewToken] = useState<string | null>(null);
  const [passkeyLabel, setPasskeyLabel] = useState("My iPhone");

  const [walletName, setWalletName] = useState("");
  const [walletShort, setWalletShort] = useState("");
  const [walletKind, setWalletKind] = useState<WalletKind>("bank");
  const [walletColor, setWalletColor] = useState<string>(WALLET_COLORS[4]);

  const [budgetErr, setBudgetErr] = useState("");
  const [walletErr, setWalletErr] = useState("");
  const [passkeyErr, setPasskeyErr] = useState("");
  const [tokenErr, setTokenErr] = useState("");
  const [busy, setBusy] = useState(false);

  const [confirmWalletId, setConfirmWalletId] = useState<string | null>(null);
  const [confirmPasskeyId, setConfirmPasskeyId] = useState<string | null>(null);
  const [confirmTokenId, setConfirmTokenId] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => {
    setLimitRm(String(Math.round(settings.monthly_budget_sen / 100)));
  }, [settings.monthly_budget_sen]);

  async function refreshSecurity() {
    try {
      const [pk, tk, aud] = await Promise.all([api.passkeyList(), api.listTokens(), api.auditLogs()]);
      setPasskeys(pk);
      setTokens(tk);
      setAuditLogs(aud);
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
      setBudgetErr("Monthly limit must be at least RM 100");
      return;
    }
    setBudgetErr("");
    try {
      const updated = await api.saveSettings({ monthly_budget_sen: sen });
      onSettingsChanged(updated);
      onToast(`Limit saved: ${rm(sen)}`);
    } catch (err) {
      setBudgetErr(err instanceof ApiError ? err.message : "Could not save limit");
    }
  }

  async function addWallet() {
    const name = walletName.trim();
    if (!name) {
      setWalletErr("Enter a bank or e-wallet name");
      return;
    }
    setBusy(true);
    setWalletErr("");
    try {
      await api.createWallet({
        name,
        short: walletShort.trim() || name.split(/\s+/)[0].slice(0, 12),
        kind: walletKind,
        color: walletColor,
        primary: true,
      });
      setWalletName("");
      setWalletShort("");
      onToast(`Added ${name}`);
      onWalletsChanged();
    } catch (err) {
      setWalletErr(err instanceof ApiError ? err.message : "Could not add wallet");
    } finally {
      setBusy(false);
    }
  }

  async function removeWallet(w: WalletDef) {
    setWalletErr("");
    setConfirmWalletId(null);
    try {
      await api.deleteWallet(w.id);
      onToast(`Removed ${w.name}`);
      onWalletsChanged();
    } catch (err) {
      setWalletErr(err instanceof ApiError ? err.message : "Could not remove wallet");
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
    setPasskeyErr("");
    try {
      const { challengeId, options } = await api.passkeyRegisterOptions();
      const response = await startRegistration({ optionsJSON: options });
      await api.passkeyRegisterVerify(challengeId, response, passkeyLabel.trim() || "Passkey");
      onToast("Passkey registered!");
      await refreshSecurity();
    } catch (err) {
      setPasskeyErr(err instanceof Error ? err.message : "Passkey registration failed");
    } finally {
      setBusy(false);
    }
  }

  async function removePasskey(id: string) {
    setConfirmPasskeyId(null);
    try {
      await api.passkeyDelete(id);
      onToast("Passkey removed");
      await refreshSecurity();
    } catch {
      setPasskeyErr("Could not remove passkey");
    }
  }

  async function createToken() {
    setBusy(true);
    setTokenErr("");
    try {
      const created = await api.createToken(tokLabel, tokScope);
      setNewToken(created.token);
      onToast("Token created — copy it now!");
      await refreshSecurity();
    } catch (err) {
      setTokenErr(err instanceof ApiError ? err.message : "Could not create token");
    } finally {
      setBusy(false);
    }
  }

  async function revokeToken(id: string) {
    setConfirmTokenId(null);
    try {
      await api.revokeToken(id);
      onToast("Token revoked");
      await refreshSecurity();
    } catch {
      setTokenErr("Could not revoke token");
    }
  }

  function copy(text: string) {
    void navigator.clipboard?.writeText(text);
    onToast("Copied to clipboard");
  }

  const fmtTime = (ms: number) =>
    new Date(ms).toLocaleString("en-MY", {
      timeZone: "Asia/Kuala_Lumpur",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <div>
      <h1 style={{ marginBottom: 12 }}>Setup &amp; Security</h1>

      <div className="card">
        <label htmlFor="b-limit" style={{ marginTop: 0 }}>
          Monthly Spending Limit (RM)
        </label>
        {budgetErr && <div className="error-box" style={{ marginTop: 6 }}>{budgetErr}</div>}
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

      <h2>Banks &amp; e-Wallets</h2>
      <div className="card">
        {walletErr && <div className="error-box">{walletErr}</div>}
        {wallets.map((w) => (
          <div key={w.id} style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
            <div className="row">
              <div className="row-start">
                <span className="wdot" style={{ background: w.color, width: 12, height: 12 }} />
                <div>
                  <b style={{ fontSize: 13.5 }}>{w.name}</b>{" "}
                  <span className="tag">{WALLET_KIND_LABELS[w.kind] ?? w.kind}</span>
                </div>
              </div>
              {w.id !== "cash" ? (
                <button
                  className="link"
                  style={{ fontSize: 12.5 }}
                  onClick={() => setConfirmWalletId(confirmWalletId === w.id ? null : w.id)}
                >
                  Remove
                </button>
              ) : (
                <span className="small">Default</span>
              )}
            </div>
            {confirmWalletId === w.id && (
              <div className="confirm-inline">
                <span>Remove {w.name}?</span>
                <div className="row-start" style={{ gap: 6 }}>
                  <button className="btn ghost sm" onClick={() => setConfirmWalletId(null)}>
                    Cancel
                  </button>
                  <button className="btn danger sm" onClick={() => void removeWallet(w)}>
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}

        <div style={{ marginTop: 12 }}>
          <div className="small" style={{ fontWeight: 700, marginBottom: 4 }}>
            Quick presets:
          </div>
          <div className="scroll-chips" style={{ paddingTop: 2 }}>
            {WALLET_PRESETS.filter((p) => !wallets.some((w) => w.name.toLowerCase() === p.name.toLowerCase())).map(
              (preset) => (
                <button
                  key={preset.name}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setWalletName(preset.name);
                    setWalletShort(preset.short);
                    setWalletKind(preset.kind);
                    setWalletColor(preset.color);
                  }}
                >
                  <span className="wdot" style={{ background: preset.color }} />
                  {preset.short}
                </button>
              )
            )}
          </div>

          <label htmlFor="w-name">Add Bank, e-Wallet or Card</label>
          <input
            id="w-name"
            value={walletName}
            onChange={(e) => setWalletName(e.target.value)}
            placeholder="e.g. CIMB Bank, GXBank, GrabPay"
            maxLength={40}
          />
          <div className="grid2">
            <div>
              <label htmlFor="w-short">Short label (optional)</label>
              <input
                id="w-short"
                value={walletShort}
                onChange={(e) => setWalletShort(e.target.value)}
                placeholder="e.g. GXBank"
                maxLength={12}
              />
            </div>
            <div>
              <label htmlFor="w-kind">Type</label>
              <select
                id="w-kind"
                value={walletKind}
                onChange={(e) => setWalletKind(e.target.value as WalletKind)}
              >
                <option value="bank">Bank</option>
                <option value="ewallet">e-Wallet</option>
                <option value="card">Card</option>
              </select>
            </div>
          </div>
          <label>Color</label>
          <div className="row-start" style={{ gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            {WALLET_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color ${hex}`}
                onClick={() => setWalletColor(hex)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background: hex,
                  border: walletColor === hex ? "3px solid var(--ink)" : "2px solid transparent",
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
          <button className="btn alt" disabled={busy || !walletName.trim()} onClick={() => void addWallet()}>
            + Add Wallet
          </button>
        </div>
      </div>

      <h2>Passkeys (Face ID / Touch ID)</h2>
      <div className="card">
        {passkeyErr && <div className="error-box">{passkeyErr}</div>}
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
            <div key={p.id} style={{ marginTop: 6 }}>
              <div className="row small">
                <span>🔐 {p.label}</span>
                <button
                  className="link"
                  style={{ fontSize: 12.5 }}
                  onClick={() => setConfirmPasskeyId(confirmPasskeyId === p.id ? null : p.id)}
                >
                  Remove
                </button>
              </div>
              {confirmPasskeyId === p.id && (
                <div className="confirm-inline">
                  <span>Remove passkey?</span>
                  <div className="row-start" style={{ gap: 6 }}>
                    <button className="btn ghost sm" onClick={() => setConfirmPasskeyId(null)}>
                      Cancel
                    </button>
                    <button className="btn danger sm" onClick={() => void removePasskey(p.id)}>
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <h2>Webhook &amp; MCP Tokens</h2>
      <div className="card">
        {tokenErr && <div className="error-box">{tokenErr}</div>}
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
          <div key={t.id} style={{ marginTop: 8, opacity: t.revoked_at ? 0.5 : 1 }}>
            <div className="row small">
              <div>
                <b>{t.label}</b> • <code>{t.prefix}…</code>
                <div className="small">
                  {t.scope}
                  {t.last_used_at ? ` • used ${fmtTime(t.last_used_at)}` : ""}
                  {t.revoked_at ? " • revoked" : ""}
                </div>
              </div>
              {!t.revoked_at && (
                <button
                  className="link"
                  style={{ fontSize: 12.5 }}
                  onClick={() => setConfirmTokenId(confirmTokenId === t.id ? null : t.id)}
                >
                  Revoke
                </button>
              )}
            </div>
            {confirmTokenId === t.id && (
              <div className="confirm-inline">
                <span>Revoke {t.label}?</span>
                <div className="row-start" style={{ gap: 6 }}>
                  <button className="btn ghost sm" onClick={() => setConfirmTokenId(null)}>
                    Cancel
                  </button>
                  <button className="btn danger sm" onClick={() => void revokeToken(t.id)}>
                    Revoke
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <h2>Recent Activity (Audit Log)</h2>
      <div className="card tight">
        <details onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) void refreshSecurity(); }}>
          <summary>
            <span>🧾 View auto-track &amp; security events</span>
            <span className="small">{auditLogs.length}</span>
          </summary>
          {auditLogs.length === 0 ? (
            <div className="small">No events recorded yet.</div>
          ) : (
            auditLogs.slice(0, 12).map((a) => (
              <div key={a.id} className="audit-row">
                <div>
                  <b>{a.action}</b> <span className="tag src">{a.source}</span>
                  {a.detail && <div className="small">{a.detail}</div>}
                </div>
                <span className="small" style={{ whiteSpace: "nowrap" }}>
                  {fmtTime(a.created_at)}
                </span>
              </div>
            ))
          )}
        </details>
      </div>

      <h2>Integration Endpoints</h2>
      <div className="card tight">
        <details>
          <summary>
            <span>⚡ Apple Pay, Bank Alerts &amp; Gmail Webhooks</span>
            <span className="small">View</span>
          </summary>
          <div className="small">
            Apple Pay: <code>POST /api/webhook/apple-pay</code>
            <br />
            Bank Alerts: <code>POST /api/webhook/notification</code>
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
          <a
            className="btn ghost sm"
            href="/api/export?format=csv"
            download
            style={{ width: "100%", textDecoration: "none" }}
          >
            ⬇ CSV
          </a>
          <a
            className="btn ghost sm"
            href="/api/export?format=json"
            download
            style={{ width: "100%", textDecoration: "none" }}
          >
            ⬇ JSON
          </a>
        </div>
        {!confirmLogout ? (
          <button className="btn danger" style={{ marginTop: 12 }} onClick={() => setConfirmLogout(true)}>
            Sign Out
          </button>
        ) : (
          <div className="confirm-inline" style={{ marginTop: 12 }}>
            <span>Sign out of DuitLog?</span>
            <div className="row-start" style={{ gap: 6 }}>
              <button className="btn ghost sm" onClick={() => setConfirmLogout(false)}>
                Cancel
              </button>
              <button className="btn danger sm" onClick={onLogout}>
                Sign Out
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
