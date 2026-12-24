# Deploy DuitLog on Cloudflare (RM0 / Free Tier)

This deploys both the PWA frontend and the Worker API + D1 database + MCP server to a single `*.workers.dev` URL.

## 1. Prerequisites
- Node.js **>= 22.19** (bundled via `devDependencies` as `node`, so `npm run` scripts work automatically)
- A free Cloudflare account

Log in to Wrangler (using the project's bundled Node 22 if your system Node is older):
```bash
./node_modules/.bin/node ./node_modules/.bin/wrangler login
```

## 2. Create the D1 Database
```bash
./node_modules/.bin/node ./node_modules/.bin/wrangler d1 create budget-tracker
```
Copy the returned `database_id` into `wrangler.jsonc`, replacing `REPLACE_WITH_D1_DATABASE_ID`.

## 3. Generate & Set Strong Secrets (Never Commit These!)
Generate two independent 32-byte random secrets:
```bash
openssl rand -base64 32   # use as APP_TOKEN
openssl rand -base64 32   # use as DATA_ENCRYPTION_KEY
```

Save them as encrypted Cloudflare Worker Secrets:
```bash
./node_modules/.bin/node ./node_modules/.bin/wrangler secret put APP_TOKEN
./node_modules/.bin/node ./node_modules/.bin/wrangler secret put DATA_ENCRYPTION_KEY
```

*(Optional but recommended for best DuitNow screenshot OCR — free tier):*
```bash
./node_modules/.bin/node ./node_modules/.bin/wrangler secret put GEMINI_API_KEY
# Optional secondary fallback:
./node_modules/.bin/node ./node_modules/.bin/wrangler secret put GROQ_API_KEY
```
If you skip both API keys, DuitLog automatically falls back to **Cloudflare Workers AI** (`@cf/google/gemma-4-26b-a4b-it`) and the built-in Malaysian heuristic parser for text expenses.

> **Important:** Back up your `DATA_ENCRYPTION_KEY` in a password manager (e.g., Apple Passwords / 1Password). If you lose it, encrypted `merchant` and `note` fields in D1 cannot be decrypted.

## 4. Test, Migrate & Deploy
```bash
npm run deploy
```
This runs:
1. `npm test` (unit + Worker integration tests)
2. `npm run build` (TypeScript strict check + Vite production build)
3. `wrangler d1 migrations apply DB --remote` (creates D1 tables)
4. `wrangler deploy` (publishes to `https://budget-tracker.<your-subdomain>.workers.dev`)

## 5. First-Time iPhone Setup
1. Open your `*.workers.dev` URL in Safari.
2. Sign in once with `APP_TOKEN`.
3. Tap **Setup → Passkeys → Add** to register **Face ID**.
4. Tap **Share → Add to Home Screen** to install as a full-screen PWA.
5. Under **Setup → Webhook & MCP Tokens**, generate a `webhook_write` token for your iPhone Shortcuts.
