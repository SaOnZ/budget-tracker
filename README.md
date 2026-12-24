# DuitLog

A personal Malaysian spending tracker for iPhone, built to run on free tiers. Log expenses automatically from Apple Pay, bank alerts, or receipts, check the AI's draft, and follow your monthly budget. It installs to the Home Screen as a web app, for one user.

<p>
  <img src="docs/images/home.png" alt="Home screen with monthly spend ring, budget left and wallet filters" width="200">
  <img src="docs/images/add.png" alt="Log spending sheet with manual entry, receipt AI, text AI and auto-log tabs" width="200">
  <img src="docs/images/insights.png" alt="Insights screen with wallet breakdown, daily spending chart and category caps" width="200">
  <img src="docs/images/ai.png" alt="AI assistant chat for spending questions and logging expenses" width="200">
</p>

The screenshots use made-up data.

## Features

**Logging**
- Apple Pay silent auto-logging via iPhone Shortcuts (`POST /api/webhook/apple-pay`)
- Bank push notification webhook with promo, OTP/TAC, reload, and incoming transfer filtering (`POST /api/webhook/notification`)
- DuitNow QR or receipt screenshot AI OCR via Share Sheet or in-app upload (`POST /api/webhook/receipt`)
- Interactive iPhone Back Tap Quick Log shortcut for instant entry (`POST /api/webhook/quick-log`)
- Bank alert email sync via free Gmail Apps Script (`POST /api/webhook/email`)
- Quick text, manual entry, and offline write queue that syncs when back online
- ±10 minute deduplication by amount and wallet so overlapping alerts never double-count

**Wallets & budgets**
- Pre-configured for MAE Wallet, TNG eWallet, RHB Bank, Bank Islam, and Cash — plus custom banks, e-wallets, and cards
- Monthly budget ring with safe-per-day pacing and per-category spending caps
- Split-bill reimbursement offset so Insights show your true net spend
- Merchant auto-categorization rules and recurring bill tracking

**Insights & AI**
- Scrubbable 7- or 14-day daily spending bar chart, wallet breakdown, and category drill-downs
- Search, wallet filters, swipe copy/delete with Undo, and pull-to-refresh
- Built-in AI budget chat with confirm-before-write action cards
- Remote MCP server (`POST /mcp`) with scoped `mcp_read` and `mcp_readwrite` tokens
- CSV and JSON export

## How it works

```
iPhone web app (React) + iPhone Shortcuts / Gmail
        │
        ▼
Cloudflare Worker (serves the app, /api and /mcp)
  ├─► Gemini API (main AI, optional)
  ├─► Groq API (backup AI, optional)
  ├─► Workers AI (final backup)
  ├─► Built-in Malaysian text parser
  └─► D1 database (AES-256-GCM encrypted fields)
```

| Part | Used |
|---|---|
| App | React 19, TypeScript, Vite |
| Server and database | Cloudflare Workers, D1 |
| AI | Gemini `gemini-2.5-flash` (main), Groq `qwen/qwen3.8-27b` (backup), Workers AI `@cf/google/gemma-4-26b-a4b-it` (final backup), built-in Malaysian parser |
| Auth and encryption | WebAuthn Passkeys (`@simplewebauthn/server`), Web Crypto AES-256-GCM |
| MCP server | JSON-RPC 2.0 at `/mcp` |
| Tests | Vitest |

Model names are settings in `wrangler.jsonc`. Free limits and models can change.

## Set up your own

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account, Node.js with npm (the project installs its own Node 22 for its scripts), and optionally free API keys from [Google AI Studio](https://aistudio.google.com) and [Groq](https://console.groq.com).

1. Install and sign in:
   ```
   git clone https://github.com/SaOnZ/budget-tracker.git
   cd budget-tracker
   npm install
   npx wrangler login
   ```
2. Create your database, then put the printed `database_id` in `wrangler.jsonc` in place of the one there:
   ```
   npx wrangler d1 create budget-tracker
   ```
3. Set the secrets. Generate two separate random values and save them in a password manager (especially `DATA_ENCRYPTION_KEY`). `GEMINI_API_KEY` and `GROQ_API_KEY` are optional — without them, DuitLog falls back to Workers AI and the built-in Malaysian parser:
   ```
   openssl rand -base64 32
   npx wrangler secret put APP_TOKEN
   npx wrangler secret put DATA_ENCRYPTION_KEY
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put GROQ_API_KEY
   ```
4. Deploy. This runs the tests, builds, applies D1 migrations, and publishes. Cloudflare asks for a `workers.dev` subdomain the first time.
   ```
   npm run deploy
   ```
5. On the iPhone, open the address in Safari, log in with `APP_TOKEN`, register a Face ID Passkey in **Setup**, and tap **Share → Add to Home Screen**. Create a `webhook_write` token in **Setup** for Shortcuts or Gmail.

More guides: [Cloudflare deploy guide](docs/DEPLOY.md), [iPhone Shortcuts setup](docs/IPHONE_SHORTCUTS.md), [Gmail Apps Script](docs/GMAIL_APPS_SCRIPT.js).

## Develop

Create `.dev.vars` (ignored by git):

```
APP_TOKEN=any-local-token
DATA_ENCRYPTION_KEY=any-long-random-local-key
GEMINI_API_KEY=your-gemini-key
GROQ_API_KEY=your-groq-key
```

Then:

```
npx wrangler d1 migrations apply DB --local
npm run dev
npm test
```

Workers AI is off in local development, so AI calls without `GEMINI_API_KEY` or `GROQ_API_KEY` fall back to the built-in parser.

## Project layout

| Path | Contents |
|---|---|
| `src/` | The app: `screens/`, motion/charts, offline queue, and core helpers in `core.ts` |
| `worker/` | API, auth, passkeys, AES-256-GCM encryption, AI providers, MCP server, D1 store |
| `migrations/` | Database schema migrations |
| `public/` | Static shell, manifest, service worker, and security headers |
| `test/` | Unit and Worker integration tests |
| `docs/` | Deploy guide, iPhone Shortcuts guide, Gmail script, screenshots |
| `CONTRIBUTING.md` | Branching, commit, PR, and secret-hygiene workflow |

## Security and privacy

- Single-owner master token plus WebAuthn Passkeys (Face ID / Touch ID). The browser gets a separate SHA-256 hashed `HttpOnly`, `Secure`, `SameSite=Strict` session cookie.
- Merchant names, notes, merchant auto-rules, and recurring bill names are encrypted with AES-256-GCM inside the Worker before writing to D1.
- Scoped API tokens keep iPhone Shortcuts and Gmail **write-only** (`webhook_write`) and limit MCP clients to `mcp_read` or `mcp_readwrite`.
- Login rate limiting by IPv6 `/64` (5 attempts / 15 min per IP, 50 / hr global), origin checks, strict CSP and security headers, and an append-only `audit_logs` table.
- IC numbers, email addresses, phone numbers, and 10–19 digit account or card numbers are stripped before external AI calls.
- Note on Google AI Studio: the Free Tier may use prompts and screenshots to improve Google products; the Paid Tier (pay-as-you-go or claimed credits) does not.
- No secrets in this repository.

## Limits

- TNG eWallet does not send iOS push notifications for in-app DuitNow QR payments — use the Back Tap Quick Log shortcut or Share Sheet screenshot OCR instead.
- AI receipt OCR and categorization can make mistakes, especially on blurry receipts. Check the draft before saving.
- If you lose `DATA_ENCRYPTION_KEY`, encrypted merchant names, notes, rules, and recurring bill names in D1 cannot be decrypted. Back it up in a password manager.
- Offline mode queues manual entries locally until you are back online; AI OCR, chat, and webhooks require a network connection.
