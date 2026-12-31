import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { api, ApiError } from "../api.ts";
import { catOf, rm, walletOf, type TransactionInput, type WalletDef } from "../core.ts";

export interface ChatMessage {
  role: "user" | "ai";
  text: string;
  provider?: string;
  proposal?: TransactionInput & { status: "pending" | "saved" | "cancelled" };
}

export function AiChat({
  month,
  wallets,
  messages,
  onMessagesChange,
  onClearChat,
  aiConfirmWrite,
  onEditProposal,
  onSaved,
  onOpenSetup,
  onToast,
}: {
  month: string;
  wallets: WalletDef[];
  messages: ChatMessage[];
  onMessagesChange: Dispatch<SetStateAction<ChatMessage[]>>;
  onClearChat: () => void;
  aiConfirmWrite: boolean;
  onEditProposal: (draft: TransactionInput) => void;
  onSaved: () => void;
  onOpenSetup: () => void;
  onToast: (msg: string) => void;
}) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy]);

  async function send(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    onMessagesChange((prev) => [...prev, { role: "user", text: clean }]);
    setInput("");
    setBusy(true);
    try {
      const res = await api.aiChat(clean, month);
      if (res.proposal && !aiConfirmWrite) {
        await api.createTx(res.proposal);
        onSaved();
        onToast(`AI saved ${rm(res.proposal.amount_sen)}`);
        onMessagesChange((prev) => [
          ...prev,
          { role: "ai", text: res.reply, provider: res.provider, proposal: { ...res.proposal!, status: "saved" } },
        ]);
      } else {
        onMessagesChange((prev) => [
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
      onMessagesChange((prev) => [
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
      onMessagesChange((prev) =>
        prev.map((m, i) => (i === idx && m.proposal ? { ...m, proposal: { ...m.proposal, status: "saved" } } : m))
      );
      onSaved();
      onToast(`Saved ${rm(msg.proposal.amount_sen)}`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : "Could not save entry");
    }
  }

  function cancelProposal(idx: number) {
    onMessagesChange((prev) =>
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
        <div>
          <div className="small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Money-Flow AI
          </div>
          <h1>AI Assistant</h1>
        </div>
        <div className="row-start" style={{ gap: 6 }}>
          <span className="tag src">{aiConfirmWrite ? "Confirm Writes" : "Auto Write"}</span>
          {messages.length > 1 && (
            <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={onClearChat}>
              Clear
            </button>
          )}
          <button className="icon-btn" aria-label="Setup & Security" onClick={onOpenSetup}>
            ⚙️
          </button>
        </div>
      </div>
      <p className="small" style={{ marginBottom: 8 }}>
        No raw SQL &amp; no bank numbers are ever sent to AI providers.
      </p>

      <div className="scroll-chips" style={{ marginBottom: 6 }}>
        {[
          "How much did I save this month?",
          "What's my net worth?",
          "Transfer RM 200 RHB to TNG",
          "Save RM 500 to Emergency Fund",
          "Log RM 16.50 kopi at Zus using RHB",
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
            {m.provider && (
              <div className="small" style={{ marginTop: 4, opacity: 0.75 }}>
                via {m.provider}
              </div>
            )}
            {m.proposal && (
              <div className="proposal">
                <div className="proposal-head">
                  {m.proposal.status === "saved"
                    ? "✓ Saved to Ledger"
                    : m.proposal.status === "cancelled"
                    ? "Cancelled"
                    : `Proposed ${(m.proposal.tx_type ?? "expense").toUpperCase()} (Confirm)`}
                </div>
                <div>
                  <b>{m.proposal.merchant}</b> — <b className="num">{rm(m.proposal.amount_sen)}</b>
                </div>
                <div className="small">
                  {catOf(m.proposal.category, m.proposal.tx_type).icon}{" "}
                  {catOf(m.proposal.category, m.proposal.tx_type).name} •{" "}
                  {walletOf(m.proposal.wallet, wallets).short}
                  {m.proposal.to_wallet ? ` → ${walletOf(m.proposal.to_wallet, wallets).short}` : ""} •{" "}
                  {m.proposal.tx_date}
                </div>
                {m.proposal.status === "pending" && (
                  <div className="row" style={{ marginTop: 8, gap: 6 }}>
                    <button className="btn sm" style={{ flex: 1 }} onClick={() => void confirmProposal(i)}>
                      Save
                    </button>
                    <button
                      className="btn alt sm"
                      style={{ flex: 1 }}
                      onClick={() => onEditProposal(m.proposal!)}
                    >
                      Edit
                    </button>
                    <button className="btn ghost sm" onClick={() => cancelProposal(i)}>
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble ai small">Thinking…</div>}
        <div ref={endRef} />
      </div>

      <form className="chat-dock" onSubmit={onSubmit}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask net worth, cash flow, or log RM…"
        />
        <button className="btn" type="submit" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
