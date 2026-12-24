import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api.ts";
import { catOf, formatMonthLabel, rm, walletOf, type TransactionInput, type WalletDef } from "../core.ts";

interface ChatMessage {
  role: "user" | "ai";
  text: string;
  provider?: string;
  proposal?: TransactionInput & { status: "pending" | "saved" | "cancelled" };
}

export function AiChat({
  month,
  wallets,
  aiConfirmWrite,
  onSaved,
  onToast,
}: {
  month: string;
  wallets: WalletDef[];
  aiConfirmWrite: boolean;
  onSaved: () => void;
  onToast: (msg: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "ai",
      text: `Hi! I'm connected to your ${formatMonthLabel(month)} spending summary (PII stripped before any cloud AI call). Ask about your spending or tell me an expense to log.`,
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    setMessages((prev) => [...prev, { role: "user", text: clean }]);
    setInput("");
    setBusy(true);
    try {
      const res = await api.aiChat(clean, month);
      if (res.proposal && !aiConfirmWrite) {
        await api.createTx(res.proposal);
        onSaved();
        onToast(`AI saved ${rm(res.proposal.amount_sen)}`);
        setMessages((prev) => [
          ...prev,
          { role: "ai", text: res.reply, provider: res.provider, proposal: { ...res.proposal!, status: "saved" } },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: "ai",
            text: res.reply,
            provider: res.provider,
            proposal: res.proposal ? { ...res.proposal, status: "pending" } : undefined,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "ai", text: err instanceof ApiError ? err.message : "AI is unavailable right now." },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function confirmProposal(idx: number) {
    const msg = messages[idx];
    if (!msg?.proposal || msg.proposal.status !== "pending") return;
    try {
      await api.createTx(msg.proposal);
      setMessages((prev) =>
        prev.map((m, i) => (i === idx && m.proposal ? { ...m, proposal: { ...m.proposal, status: "saved" } } : m))
      );
      onSaved();
      onToast(`Saved ${rm(msg.proposal.amount_sen)}`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : "Could not save expense");
    }
  }

  function cancelProposal(idx: number) {
    setMessages((prev) =>
      prev.map((m, i) => (i === idx && m.proposal ? { ...m, proposal: { ...m.proposal, status: "cancelled" } } : m))
    );
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  return (
    <div>
      <div className="header" style={{ marginBottom: 4 }}>
        <h1>AI Assistant</h1>
        <span className="tag src">{aiConfirmWrite ? "Confirm Writes" : "Auto Write"}</span>
      </div>
      <p className="small" style={{ marginBottom: 8 }}>
        No raw SQL &amp; no bank numbers are ever sent to AI providers.
      </p>

      <div className="chips" style={{ marginBottom: 6 }}>
        {[
          "How much on Food & Drinks this month?",
          "Which wallet do I spend most from?",
          "Am I on track for my budget?",
          "Log RM 16.50 kopi at Zus using MAE",
        ].map((prompt) => (
          <button key={prompt} className="chip" disabled={busy} onClick={() => void send(prompt)}>
            {prompt.length > 26 ? prompt.slice(0, 24) + "…" : prompt}
          </button>
        ))}
      </div>

      <div className="chat-wrap">
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            <div>{m.text}</div>
            {m.provider && <div className="small" style={{ marginTop: 4, opacity: 0.75 }}>via {m.provider}</div>}
            {m.proposal && (
              <div className="proposal">
                <div className="proposal-head">
                  {m.proposal.status === "saved"
                    ? "✓ Saved to Ledger"
                    : m.proposal.status === "cancelled"
                    ? "Cancelled"
                    : "Proposed AI Write (Confirm)"}
                </div>
                <div>
                  <b>{m.proposal.merchant}</b> — <b className="num">{rm(m.proposal.amount_sen)}</b>
                </div>
                <div className="small">
                  {catOf(m.proposal.category).icon} {catOf(m.proposal.category).name} •{" "}
                  {walletOf(m.proposal.wallet, wallets).name} • {m.proposal.tx_date}
                </div>
                {m.proposal.status === "pending" && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="btn sm" style={{ flex: 1 }} onClick={() => void confirmProposal(i)}>
                      Confirm &amp; Save
                    </button>
                    <button className="btn ghost sm" style={{ flex: 1 }} onClick={() => cancelProposal(i)}>
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble ai small">Thinking…</div>}
      </div>

      <form className="chat-form" onSubmit={onSubmit}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about spending or log an expense…"
        />
        <button className="btn" type="submit" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
