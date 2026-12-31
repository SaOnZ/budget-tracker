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
  CATEGORIES,
  catOf,
  parseRmToSen,
  rm,
  type CategoryBudgets,
  type CategoryId,
  type MerchantRule,
} from "../core.ts";

export function Setup({
  settings,
  rules,
  categoryBudgets,
  onSettingsChanged,
  onDataChanged,
  onBack,
  onLogout,
  onToast,
}: {
  settings: SettingsData;
  rules: MerchantRule[];
  categoryBudgets: CategoryBudgets;
  onSettingsChanged: (s: SettingsData) => void;
  onDataChanged: () => void;
  onBack: () => void;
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

  const [budgetErr, setBudgetErr] = useState("");
  const [passkeyErr, setPasskeyErr] = useState("");
  const [tokenErr, setTokenErr] = useState("");
  const [busy, setBusy] = useState(false);

  const [confirmPasskeyId, setConfirmPasskeyId] = useState<string | null>(null);
  const [confirmTokenId, setConfirmTokenId] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const [rulePattern, setRulePattern] = useState("");
  const [ruleCat, setRuleCat] = useState<CategoryId>("food");
  const [capCat, setCapCat] = useState<CategoryId>("food");
  const [capRm, setCapRm] = useState("");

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

  async function toggleSetting(key: "ai_confirm_write" | "auto_log_income" | "auto_log_transfers") {
    try {
      const updated = await api.saveSettings({ [key]: !settings[key] });
      onSettingsChanged(updated);
      onToast("Setting saved");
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
      <div className="row" style={{ marginBottom: 8 }}>
        <button className="link" style={{ padding: 0 }} onClick={onBack}>
          ‹ Back
        </button>
        <span className="small" style={{ fontWeight: 700, textTransform: "uppercase" }}>
          Admin &amp; Security
        </span>
      </div>
      <h1 style={{ marginBottom: 12 }}>Setup</h1>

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

      <h2>Smart Auto-Notification Tracking</h2>
      <div className="card tight">
        <div className="row" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
          <div>
            <b style={{ fontSize: 13.5 }}>Auto-log Income Alerts</b>
            <div className="small">Salary, DuitNow received, dividends, refunds</div>
          </div>
          <button
            className={`toggle ${settings.auto_log_income ? "on" : ""}`}
            aria-label="Toggle auto-log income"
            onClick={() => void toggleSetting("auto_log_income")}
          >
            <i />
          </button>
        </div>
        <div className="row" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
          <div>
            <b style={{ fontSize: 13.5 }}>Auto-log Reload Transfers</b>
            <div className="small">e-Wallet reloads treated as neutral transfers</div>
          </div>
          <button
            className={`toggle ${settings.auto_log_transfers ? "on" : ""}`}
            aria-label="Toggle auto-log transfers"
            onClick={() => void toggleSetting("auto_log_transfers")}
          >
            <i />
          </button>
        </div>
        <div className="row" style={{ padding: "8px 0" }}>
          <div>
            <b style={{ fontSize: 13.5 }}>Strict Ad &amp; Promo Blocker</b>
            <div className="small">Blocks GOpinjam, ads, surveys, OTP &amp; declined alerts</div>
          </div>
          <span className="status-ok">Active</span>
        </div>
      </div>

      <h2>Smart Merchant Auto-Rules</h2>
      <div className="card tight">
        <details>
          <summary>
            <span>🧠 Auto-categorize repeat merchants</span>
            <span className="small">{rules.length}</span>
          </summary>
          {rules.map((r) => (
            <div key={r.id} className="audit-row">
              <span>
                <b>{r.pattern}</b> → {catOf(r.category, "expense").icon} {catOf(r.category, "expense").name}
              </span>
              <button
                className="link"
                style={{ fontSize: 12 }}
                onClick={async () => {
                  await api.deleteRule(r.id);
                  onToast("Rule removed");
                  onDataChanged();
                }}
              >
                ×
              </button>
            </div>
          ))}
          <label htmlFor="rule-pat">Merchant keyword</label>
          <input id="rule-pat" value={rulePattern} onChange={(e) => setRulePattern(e.target.value)} placeholder="e.g. ZUS Coffee, Setel" />
          <label htmlFor="rule-cat">Assign Category</label>
          <select id="rule-cat" value={ruleCat} onChange={(e) => setRuleCat(e.target.value as CategoryId)}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
            ))}
          </select>
          <button
            className="btn alt"
            disabled={rulePattern.trim().length < 2}
            onClick={async () => {
              await api.createRule({ pattern: rulePattern.trim(), category: ruleCat });
              setRulePattern("");
              onToast("Auto-rule saved!");
              onDataChanged();
            }}
          >
            + Save Rule
          </button>
        </details>
      </div>

      <h2>Category Monthly Caps</h2>
      <div className="card tight">
        <details>
          <summary>
            <span>🎯 Per-category limits &amp; 80% alerts</span>
            <span className="small">{Object.keys(categoryBudgets).length}</span>
          </summary>
          {Object.entries(categoryBudgets).map(([cid, limit]) => (
            <div key={cid} className="audit-row">
              <span>
                {catOf(cid, "expense").icon} {catOf(cid, "expense").name}
              </span>
              <div className="row-start" style={{ gap: 6 }}>
                <b className="num">{rm(limit)}</b>
                <button
                  className="link"
                  style={{ fontSize: 12 }}
                  onClick={async () => {
                    await api.setCategoryBudget(cid as CategoryId, 0);
                    onToast("Cap cleared");
                    onDataChanged();
                  }}
                >
                  ×
                </button>
              </div>
            </div>
          ))}
          <div className="grid2" style={{ marginTop: 8 }}>
            <select value={capCat} onChange={(e) => setCapCat(e.target.value as CategoryId)}>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
              ))}
            </select>
            <input type="number" step="50" min="10" placeholder="RM cap" value={capRm} onChange={(e) => setCapRm(e.target.value)} />
          </div>
          <button
            className="btn alt"
            disabled={parseRmToSen(capRm) < 1000}
            onClick={async () => {
              await api.setCategoryBudget(capCat, parseRmToSen(capRm));
              setCapRm("");
              onToast("Category cap saved!");
              onDataChanged();
            }}
          >
            Save Cap
          </button>
        </details>
      </div>

      <h2>Passkeys (Face ID / Touch ID)</h2>
      <div className="card">
        {passkeyErr && <div className="error-box">{passkeyErr}</div>}
        <div className="row" style={{ marginBottom: 8 }}>
          <input value={passkeyLabel} onChange={(e) => setPasskeyLabel(e.target.value)} placeholder="Device label" />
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
                <button className="link" style={{ fontSize: 12.5 }} onClick={() => setConfirmPasskeyId(confirmPasskeyId === p.id ? null : p.id)}>
                  Remove
                </button>
              </div>
              {confirmPasskeyId === p.id && (
                <div className="confirm-inline">
                  <span>Remove passkey?</span>
                  <div className="row-start" style={{ gap: 6 }}>
                    <button className="btn ghost sm" onClick={() => setConfirmPasskeyId(null)}>Cancel</button>
                    <button className="btn danger sm" onClick={() => void removePasskey(p.id)}>Remove</button>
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
        <label htmlFor="tok-label" style={{ marginTop: 0 }}>Label</label>
        <input id="tok-label" value={tokLabel} onChange={(e) => setTokLabel(e.target.value)} />
        <label htmlFor="tok-scope">Permission Scope</label>
        <select id="tok-scope" value={tokScope} onChange={(e) => setTokScope(e.target.value as ApiTokenItem["scope"])}>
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
            <button className="btn sm" style={{ marginTop: 6 }} onClick={() => copy(newToken)}>Copy Token</button>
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
                <button className="link" style={{ fontSize: 12.5 }} onClick={() => setConfirmTokenId(confirmTokenId === t.id ? null : t.id)}>
                  Revoke
                </button>
              )}
            </div>
            {confirmTokenId === t.id && (
              <div className="confirm-inline">
                <span>Revoke {t.label}?</span>
                <div className="row-start" style={{ gap: 6 }}>
                  <button className="btn ghost sm" onClick={() => setConfirmTokenId(null)}>Cancel</button>
                  <button className="btn danger sm" onClick={() => void revokeToken(t.id)}>Revoke</button>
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
            auditLogs.slice(0, 15).map((a) => (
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

      <h2>Security &amp; Export</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <div>
            <b>D1 Field Encryption</b>
            <div className="small">merchants, notes, rules, bills &amp; goals</div>
          </div>
          <span className="status-ok">🔒 AES-256-GCM</span>
        </div>
        <div className="row" style={{ marginBottom: 10 }}>
          <div>
            <b>AI Confirm Before Write</b>
            <div className="small">Ask before AI saves entries</div>
          </div>
          <button
            className={`toggle ${settings.ai_confirm_write ? "on" : ""}`}
            aria-label="Toggle AI confirm before write"
            onClick={() => void toggleSetting("ai_confirm_write")}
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
        {!confirmLogout ? (
          <button className="btn danger" style={{ marginTop: 12 }} onClick={() => setConfirmLogout(true)}>
            Sign Out
          </button>
        ) : (
          <div className="confirm-inline" style={{ marginTop: 12 }}>
            <span>Sign out of DuitLog?</span>
            <div className="row-start" style={{ gap: 6 }}>
              <button className="btn ghost sm" onClick={() => setConfirmLogout(false)}>Cancel</button>
              <button className="btn danger sm" onClick={onLogout}>Sign Out</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
