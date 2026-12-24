import { startAuthentication } from "@simplewebauthn/browser";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api.ts";

export function Login({
  hasPasskeys,
  notice,
  onLoggedIn,
}: {
  hasPasskeys: boolean;
  notice?: string;
  onLoggedIn: () => void;
}) {
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitToken(e: FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.login(token.trim());
      onLoggedIn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  async function signInPasskey() {
    setBusy(true);
    setError("");
    try {
      const { challengeId, options } = await api.passkeyLoginOptions();
      const response = await startAuthentication({ optionsJSON: options });
      await api.passkeyLoginVerify(challengeId, response);
      onLoggedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Passkey login cancelled");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-badge">💰</div>
      <h1>DuitLog</h1>
      <p className="sub" style={{ margin: "6px 0 22px" }}>
        Private personal spending tracker. Sign in with Face ID / Passkey or your master token.
      </p>

      {notice && !error && <div className="notice">{notice}</div>}
      {error && <div className="error-box">{error}</div>}

      {hasPasskeys && (
        <button className="btn" disabled={busy} onClick={signInPasskey} style={{ marginBottom: 14 }}>
          🔐 Unlock with Passkey / Face ID
        </button>
      )}

      <form className="card" onSubmit={submitToken} style={{ textAlign: "left" }}>
        <label htmlFor="master-token" style={{ marginTop: 0 }}>
          Master Access Token
        </label>
        <div className="pw-wrap">
          <input
            id="master-token"
            type={showToken ? "text" : "password"}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste your APP_TOKEN"
            autoComplete="current-password"
          />
          <button
            type="button"
            className="pw-toggle"
            aria-label={showToken ? "Hide token" : "Show token"}
            onClick={() => setShowToken((v) => !v)}
          >
            {showToken ? "🙈" : "👁"}
          </button>
        </div>
        <button className="btn" type="submit" disabled={busy || !token.trim()}>
          {busy ? "Signing in…" : "Sign In"}
        </button>
      </form>
      <p className="small" style={{ marginTop: 14 }}>
        Protected by HttpOnly Strict sessions, rate limits &amp; AES-256-GCM field encryption.
      </p>
    </div>
  );
}
