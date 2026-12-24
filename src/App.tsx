import { useCallback, useEffect, useState } from "react";
import { api, type InsightsData, type SettingsData } from "./api.ts";
import { WALLETS, nowMY, type Transaction, type WalletDef } from "./core.ts";
import { Add } from "./screens/Add.tsx";
import { AiChat } from "./screens/AiChat.tsx";
import { Home } from "./screens/Home.tsx";
import { Insights } from "./screens/Insights.tsx";
import { Login } from "./screens/Login.tsx";
import { Setup } from "./screens/Setup.tsx";
import { TransactionDetail } from "./screens/TransactionDetail.tsx";

type Tab = "home" | "insights" | "ai" | "setup";

export function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [hasPasskeys, setHasPasskeys] = useState(false);

  const [tab, setTab] = useState<Tab>("home");
  const [addMode, setAddMode] = useState<"hub" | "receipt" | "text" | "manual" | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [month, setMonth] = useState(() => nowMY().month);
  const [wallets, setWallets] = useState<WalletDef[]>(WALLETS);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [insights, setInsights] = useState<InsightsData | null>(null);
  const [settings, setSettings] = useState<SettingsData>({
    monthly_budget_sen: 250000,
    ai_confirm_write: true,
  });
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  const loadData = useCallback(async (targetMonth: string) => {
    const [wList, txs, ins, set] = await Promise.all([
      api.listWallets(),
      api.listTx(targetMonth),
      api.insights(targetMonth),
      api.getSettings(),
    ]);
    setWallets(wList);
    setTransactions(txs);
    setInsights(ins);
    setSettings(set);
  }, []);

  useEffect(() => {
    api
      .authStatus()
      .then((s) => {
        setAuthed(s.authenticated);
        setHasPasskeys(s.hasPasskeys);
      })
      .catch(() => {})
      .finally(() => setAuthReady(true));
  }, []);

  useEffect(() => {
    if (authed) {
      void loadData(month).catch((err) => showToast(err.message ?? "Failed to load data"));
    }
  }, [authed, month, loadData, showToast]);

  async function handleLogout() {
    try {
      await api.logout();
    } finally {
      setAuthed(false);
      setTransactions([]);
      setInsights(null);
      setTab("home");
    }
  }

  if (!authReady) {
    return (
      <div className="login-wrap">
        <div className="spinner" />
        <p className="small">Loading DuitLog…</p>
      </div>
    );
  }

  if (!authed) {
    return (
      <Login
        hasPasskeys={hasPasskeys}
        onLoggedIn={() => {
          setAuthed(true);
          void loadData(month);
        }}
      />
    );
  }

  let content = null;
  if (editingTx) {
    content = (
      <TransactionDetail
        tx={editingTx}
        wallets={wallets}
        onBack={() => setEditingTx(null)}
        onChanged={() => {
          setEditingTx(null);
          void loadData(month);
        }}
        onToast={showToast}
      />
    );
  } else if (addMode) {
    content = (
      <Add
        initialMode={addMode}
        wallets={wallets}
        onCancel={() => setAddMode(null)}
        onSaved={(txDate) => {
          const savedMonth = txDate.slice(0, 7);
          setAddMode(null);
          setTab("home");
          if (savedMonth !== month) setMonth(savedMonth);
          else void loadData(month);
        }}
        onToast={showToast}
      />
    );
  } else if (tab === "home") {
    content = (
      <Home
        month={month}
        budgetSen={settings.monthly_budget_sen}
        wallets={wallets}
        transactions={transactions}
        onChangeMonth={setMonth}
        onAdd={(mode = "hub") => setAddMode(mode)}
        onOpenTx={(tx) => setEditingTx(tx)}
        onManageWallets={() => setTab("setup")}
      />
    );
  } else if (tab === "insights") {
    content = <Insights insights={insights} wallets={wallets} transactions={transactions} />;
  } else if (tab === "ai") {
    content = (
      <AiChat
        month={month}
        wallets={wallets}
        aiConfirmWrite={settings.ai_confirm_write}
        onSaved={() => void loadData(month)}
        onToast={showToast}
      />
    );
  } else {
    content = (
      <Setup
        settings={settings}
        wallets={wallets}
        onSettingsChanged={(s) => {
          setSettings(s);
          void loadData(month);
        }}
        onWalletsChanged={() => void loadData(month)}
        onLogout={() => void handleLogout()}
        onToast={showToast}
      />
    );
  }

  const navTab: Tab = addMode || editingTx ? "home" : tab;

  return (
    <div className="app-shell">
      <main className="content">{content}</main>
      <nav className="bottom-nav" aria-label="Primary">
        {(
          [
            ["home", "🏠", "Home"],
            ["insights", "📊", "Insights"],
            ["ai", "✨", "AI"],
            ["setup", "⚙️", "Setup"],
          ] as Array<[Tab, string, string]>
        ).map(([id, ico, label]) => (
          <button
            key={id}
            className={navTab === id ? "on" : ""}
            onClick={() => {
              setAddMode(null);
              setEditingTx(null);
              setTab(id);
            }}
          >
            <span>{ico}</span>
            {label}
          </button>
        ))}
      </nav>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
