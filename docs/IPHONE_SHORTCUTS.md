# iPhone Shortcuts Setup Guide

First, create a **write-only** token in DuitLog:
**Setup → Webhook & MCP Tokens → Scope: `webhook_write` → Generate Scoped Token**.
Save the token immediately — it can only insert new spending entries and cannot read or delete data.

Replace `YOUR_WORKER_URL` with your actual `https://budget-tracker.<subdomain>.workers.dev`.

---

## 1. Apple Pay Silent Auto-Log (`Transaction` Automation)
Logs physical NFC/tap-to-pay Apple Pay purchases automatically the instant you tap.

1. Open **Shortcuts** → **Automation** tab → **`+`**.
2. Choose **Transaction** (under Wallet / Apple Pay).
3. Select **Any Card** (or your RHB / Bank Islam / MAE / custom cards).
4. Set to **Run Immediately** (turn off *Notify When Run* if shown) → **Next** → **New Blank Automation**.
5. Add **Get Details of Shortcut Input** (repeat 3 times):
   - Property: **Amount** → variable `Amount`
   - Property: **Merchant** → variable `Merchant`
   - Property: **Card or Pass** → variable `Card`
6. Add **Get Contents of URL**:
   - **URL:** `YOUR_WORKER_URL/api/webhook/apple-pay`
   - **Method:** `POST`
   - **Headers:**
     - `Authorization`: `Bearer YOUR_WEBHOOK_WRITE_TOKEN`
     - `Content-Type`: `application/json`
   - **Request Body:** `JSON`
     - `amount`: `Amount`
     - `merchant`: `Merchant`
     - `card_or_pass`: `Card`
     - `timestamp`: `Current Date` (ISO 8601 format)

---

## 2. DuitNow QR / eWallet Screenshot AI (Share Sheet)
Works with **MAE**, **TNG eWallet**, **RHB Bank**, **Bank Islam**, any custom wallet you add in Setup, and paper receipts.

1. Open **Shortcuts** → **`+`** (name it `Log to DuitLog`).
2. Tap shortcut settings (`ⓘ`) → Enable **Show in Share Sheet** → Accept **Images**.
3. Add actions:
   - **Convert Image** → JPEG (Quality ~75%).
   - **Base64 Encode** (Line Breaks: **None**).
   - **Text** → `data:image/jpeg;base64,[Base64 Encoded]`
   - **Get Contents of URL**:
     - **URL:** `YOUR_WORKER_URL/api/webhook/receipt`
     - **Method:** `POST`
     - **Headers:**
       - `Authorization`: `Bearer YOUR_WEBHOOK_WRITE_TOKEN`
       - `Content-Type`: `application/json`
     - **Request Body:** `JSON`
       - `image`: `[Text]`
   - **Show Notification** → `Logged to DuitLog!`

Usage: Right after paying via DuitNow QR, take a screenshot → tap **Share → Log to DuitLog**.

---

## 3. Siri / Action Button Quick Voice Log
1. Create a Shortcut named `Log Spending`.
2. Add **Dictate Text**.
3. Add **Get Contents of URL**:
   - **URL:** `YOUR_WORKER_URL/api/webhook/receipt`
   - **Method:** `POST`
   - **Headers:** `Authorization: Bearer YOUR_WEBHOOK_WRITE_TOKEN`
   - **Body (JSON):** `{ "text": "[Dictated Text]" }`
4. Add **Show Notification** → `Saved!`.
