/**
 * Free Gmail Apps Script for forwarding Malaysian bank/e-wallet spending alert emails
 * (Maybank/MAE, TNG eWallet, Bank Rakyat, Bank Islam, Grab, Shopee, etc.) to DuitLog.
 *
 * Setup (RM0):
 * 1. In Gmail, create a label called `BankAlerts` and a filter that applies it to
 *    your bank/e-wallet transaction alert emails (skip Inbox optional).
 * 2. Go to https://script.google.com → New Project → paste this file.
 * 3. In Project Settings → Script Properties, add:
 *      DUITLOG_URL   = https://budget-tracker.<your-subdomain>.workers.dev/api/webhook/email
 *      DUITLOG_TOKEN = <your write-only webhook_write token from Setup>
 * 4. Run `forwardBankAlerts` once to grant permissions.
 * 5. Add a Time-driven Trigger: every 5 or 10 minutes → `forwardBankAlerts`.
 */

const ALERT_LABEL = "BankAlerts";
const DONE_LABEL = "BankAlerts_Synced";

function stripSensitive(text) {
  return String(text || "")
    .replace(/\b\d{6}-\d{2}-\d{4}\b/g, "[IC]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
    .replace(/(?:\+?60|0)1\d[ -]?\d{3,4}[ -]?\d{4}\b/g, "[PHONE]")
    .replace(/\b\d(?:[ -]?\d){9,18}\b/g, "[ACCT]")
    .slice(0, 1500);
}

function forwardBankAlerts() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty("DUITLOG_URL");
  const token = props.getProperty("DUITLOG_TOKEN");
  if (!url || !token) throw new Error("Set DUITLOG_URL and DUITLOG_TOKEN in Script Properties.");

  const srcLabel = GmailApp.getUserLabelByName(ALERT_LABEL);
  if (!srcLabel) return;
  const doneLabel = GmailApp.getUserLabelByName(DONE_LABEL) || GmailApp.createLabel(DONE_LABEL);

  const threads = srcLabel.getThreads(0, 15);
  for (const thread of threads) {
    const messages = thread.getMessages();
    const latest = messages[messages.length - 1];
    const payload = {
      subject: stripSensitive(latest.getSubject()),
      body: stripSensitive(latest.getPlainBody()),
      timestamp: latest.getDate().toISOString(),
    };

    const res = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + token },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    const code = res.getResponseCode();
    if (code >= 200 && code < 300) {
      thread.removeLabel(srcLabel);
      thread.addLabel(doneLabel);
    } else {
      console.error("DuitLog webhook failed (" + code + "): " + res.getContentText().slice(0, 200));
    }
  }
}
