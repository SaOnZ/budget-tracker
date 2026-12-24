# DuitLog — Personal Spending Tracker (MYR)

Private, **RM0/month**, high-security, AI-integrated Malaysian personal spending PWA built on **Cloudflare Workers + D1 + React 19 + Vite**.

Tailored for everyday spending across **MAE Wallet**, **TNG eWallet**, **RHB Bank**, and **Bank Islam** (plus **Cash** and any custom bank/e-wallet/card you add in Setup), with:
- **Apple Pay** real-time auto-logging via iOS Shortcuts (`POST /api/webhook/apple-pay`)
- **DuitNow QR / receipt screenshot AI extraction** via Share Sheet or in-app upload (`POST /api/webhook/receipt`)
- **Bank alert email sync** via free Gmail Apps Script (`POST /api/webhook/email`)
- **Built-in AI Budget Chat** with safe confirm-before-write action cards
- **Remote MCP Server** (`POST /mcp`) with scoped `mcp_read` / `mcp_readwrite` tokens

## Security Highlights
- **Single-owner auth:** Master token + optional **WebAuthn Passkeys (Face ID / Touch ID)**
- **Hardened sessions:** `HttpOnly`, `Secure`, `SameSite=Strict` cookies; SHA-256 hashed sessions; IPv6 `/64` rate limiting (5 attempts / 15 min per IP, 50 / hr global)
- **AES-256-GCM field encryption:** `merchant` and `note` are encrypted inside the Worker before writing to D1
- **Write-only scoped webhook tokens:** iPhone Shortcuts and Gmail can only *insert* transactions (cannot read history, balances, or delete)
- **PII redaction:** IC numbers, emails, phone numbers, and 10–19 digit account/card numbers are stripped before external AI calls
- **Deduplication:** Matches `amount_sen + wallet` within a ±10 min window so Apple Pay + email alerts never double-count
- **Audit log:** Append-only `audit_logs` table tracking every create, update, delete, and duplicate skip
- **Strict CSP & headers:** Configured in `public/_headers`

## Local Development
```bash
npm install
cp .dev.vars.example .dev.vars   # fill in random local secrets
npm test
npm run build
npm run dev
```

## Guides
- [Cloudflare RM0 Deploy Guide](docs/DEPLOY.md)
- [iPhone Shortcuts Setup Guide](docs/IPHONE_SHORTCUTS.md)
- [Gmail Apps Script for Bank Alerts](docs/GMAIL_APPS_SCRIPT.js)
- [Interactive HTML Mockup](mockup.html)
