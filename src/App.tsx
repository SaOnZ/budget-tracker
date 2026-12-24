import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, type InsightsData, type SettingsData } from "./api.ts";
import {
  WALLETS,
  formatMonthLabel,
  nowMY,
  type CategoryBudgets,
  type MerchantRule,
  type RecurringBill,
  type Transaction,
  type TransactionInput,
  type WalletDef,
} from "./core.ts";
import { flushOfflineQueue, getOfflineQueue } from "./offline.ts";
import { Add } from "./screens/Add.tsx";
import { AiChat, type ChatMessage } from "./screens/AiChat.tsx";
import { Home } from "./screens/Home.tsx";
import { Insights } from "./screens/Insights.tsx";
import { Login } from "./screens/Login.tsx";
import { Setup } from "./screens/Setup.tsx";
import { TransactionDetail } from "./screens/TransactionDetail.tsx";

type Tab = "home" | "insights" | "ai" | "setup";

const welcomeMessage = (m: string): ChatMessage => ({
  role: "ai",
  text: `Hi! I'm connected to your ${formatMonthLabel(m)} spending summary (PII stripped before any cloud AI call). Ask about your spending or tell me an expense to log.`,
});

export function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [hasPasskeys, setHasPasskeys] = useState(false);
  const [loginNotice, setLoginNotice] = useState("");

  const [tab, setTab] = useState<Tab>("home");
  const [addMode, setAddMode] = useState<"hub" | "receipt" | "text" | "manual" | "confirm" | null>(null);
  const [draftOverride, setDraftOverride] = useState<TransactionInput | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [month, setMonth] = useState(() => nowMY().month);
  const [wallets, setWallets] = useState<WalletDef[]>(WALLETS);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [insights, setInsights] = useState<InsightsData | null>(null);
  const [rules, setRules] = useState<MerchantRule[]>([]);
  const [categoryBudgets, setCategoryBudgets] = useState<CategoryBudgets>({});
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);
  const [settings, setSettings] = useState<SettingsData>({
    monthly_budget_sen: 250000,
    ai_confirm_write: true,
  });

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [toast, setToast] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => [welcomeMessage(nowMY().month)]);

  const lastSyncRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const loadData = useCallback(
    async (targetMonth: string, opts: { silent?: boolean } = {}) => {
      if (!opts.silent) setLoading(true);
      setLoadError("");
      try {
        const [wList, txs, ins, set, rList, cBud, recList] = await Promise.all([
          api.listWallets(),
          api.listTx(targetMonth),
          api.insights(targetMonth),
          api.getSettings(),
          api.listRules(),
          api.listCategoryBudgets(),
          api.listRecurring(),
        ]);
        setWallets(wList);
        setTransactions(txs);
        setInsights(ins);
        setSettings(set);
        setRules(rList);
        setCategoryBudgets(cBud);
        setRecurringBills(recList);
        lastSyncRef.current = Date.now();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthed(false);
          setTransactions([]);
          setInsights(null);
          setLoginNotice("Session expired. Please sign in again.");
          return;
        }
        const msg = err instanceof ApiError ? err.message : "Could not sync data. Check your connection.";
        setLoadError(msg);
        if (!opts.silent) showToast(msg);
      } finally {
        if (!opts.silent) setLoading(false);
      }
    },
    [showToast]
  );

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

  const syncOfflineQueue = useCallback(async () => {
    if (!getOfflineQueue().length) return;
    const { synced, remaining } = await flushOfflineQueue((tx) => api.createTx(tx));
    setOfflineCount(remaining);
    if (synced > 0) {
      showToast(`Synced ${synced} offline transaction${synced > 1 ? "s" : ""}`);
      void loadData(month, { silent: true });
    }
  }, [loadData, month, showToast]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      if (authed) {
        void syncOfflineQueue();
        void loadData(month, { silent: true });
      }
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [authed, month, loadData, syncOfflineQueue]);

  // Auto-refresh when returning to the app after Apple Pay / Bank Notification auto-logging
  useEffect(() => {
    if (!authed) return;
    const maybeSync = () => {
      if (document.visibilityState === "visible" && Date.now() - lastSyncRef.current > 3000) {
        void loadData(month, { silent: true });
      }
    };
    document.addEventListener("visibilitychange", maybeSync);
    window.addEventListener("focus", maybeSync);
    return () => {
      document.removeEventListener("visibilitychange", maybeSync);
      window.removeEventListener("focus", maybeSync);
    };
  }, [authed, month, loadData]);

  useEffect(() => {
    if (authed) {
      void loadData(month);
    }
  }, [authed, month, loadData]);

  const navigateTop = () => window.scrollTo({ top: 0, behavior: "auto" });

  async function handleLogout() {
    try {
      await api.logout();
    } finally {
      setAuthed(false);
      setTransactions([]);
      setInsights(null);
      setTab("home");
      setAddMode(null);
      setDraftOverride(null);
      setEditingTx(null);
      setLoginNotice("");
      setChatMessages([welcomeMessage(nowMY().month)]);
    }
  }

  function openAdd(mode: "hub" | "receipt" | "text" | "manual" | "confirm" = "hub", draft: TransactionInput | null = null) {
    setEditingTx(null);
    setDraftOverride(draft);
    setAddMode(mode);
    navigateTop();
  }

  function openTx(tx: Transaction) {
    setAddMode(null);
    setDraftOverride(null);
    setEditingTx(tx);
    navigateTop();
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
        notice={loginNotice}
        onLoggedIn={() => {
          setLoginNotice("");
          setAuthed(true);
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
        onBack={() => {
          setEditingTx(null);
          navigateTop();
        }}
        onDuplicate={(draft) => {
          openAdd("confirm", draft);
        }}
        onChanged={() => {
          setEditingTx(null);
          void loadData(month);
          navigateTop();
        }}
        onToast={showToast}
      />
    );
  } else if (addMode) {
    content = (
      <Add
        initialMode={addMode}
        initialDraft={draftOverride}
        wallets={wallets}
        onCancel={() => {
          setAddMode(null);
          setDraftOverride(null);
          navigateTop();
        }}
        onSaved={(txDate, keepOpen) => {
          setOfflineCount(getOfflineQueue().length);
          const savedMonth = txDate.slice(0, 7);
          if (savedMonth !== month) setMonth(savedMonth);
          else if (online) void loadData(month);
          if (!keepOpen) {
            setAddMode(null);
            setDraftOverride(null);
            setTab("home");
            navigateTop();
          }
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
        categoryBudgets={categoryBudgets}
        recurringBills={recurringBills}
        loading={loading}
        onRefresh={() => void loadData(month)}
        onChangeMonth={setMonth}
        onAdd={(mode = "hub") => openAdd(mode)}
        onOpenTx={openTx}
        onPayBill={async (id) => {
          try {
            await api.payRecurring(id, month);
            showToast("Bill marked paid & logged!");
            void loadData(month);
          } catch (err) {
            showToast(err instanceof ApiError ? err.message : "Could not mark bill paid");
          }
        }}
        onManageWallets={() => {
          setTab("setup");
          navigateTop();
        }}
      />
    );
  } else if (tab === "insights") {
    content = (
      <Insights
        month={month}
        insights={insights}
        wallets={wallets}
        transactions={transactions}
        categoryBudgets={categoryBudgets}
        onSaveCategoryBudget={async (cat, limitSen) => {
          const updated = await api.setCategoryBudget(cat, limitSen);
          setCategoryBudgets(updated);
          showToast(limitSen === 0 ? "Category cap cleared" : "Category cap saved");
        }}
        onChangeMonth={setMonth}
        onOpenTx={openTx}
      />
    );
  } else if (tab === "ai") {
    content = (
      <AiChat
        month={month}
        wallets={wallets}
        messages={chatMessages}
        onMessagesChange={setChatMessages}
        onClearChat={() => setChatMessages([welcomeMessage(month)])}
        aiConfirmWrite={settings.ai_confirm_write}
        onEditProposal={(draft) => openAdd("confirm", draft)}
        onSaved={() => void loadData(month)}
        onToast={showToast}
      />
    );
  } else {
    content = (
      <Setup
        settings={settings}
        wallets={wallets}
        rules={rules}
        categoryBudgets={categoryBudgets}
        recurringBills={recurringBills}
        month={month}
        onSettingsChanged={(s) => {
          setSettings(s);
          void loadData(month);
        }}
        onWalletsChanged={() => void loadData(month)}
        onDataChanged={() => void loadData(month)}
        onLogout={() => void handleLogout()}
        onToast={showToast}
      />
    );
  }

  const navTab: Tab = addMode || editingTx ? "home" : tab;

  return (
    <div className="app-shell">
      {loading && <div className="top-progress" aria-label="Syncing" />}
      <main className={`content ${tab === "ai" && !addMode && !editingTx ? "chat-screen" : ""}`}>
        {!online && (
          <div className="status-banner offline">
            <span>📡 Offline{offlineCount > 0 ? ` • ${offlineCount} queued to sync` : " — cached view"}</span>
          </div>
        )}
        {online && offlineCount > 0 && (
          <div className="status-banner offline">
            <span>{offlineCount} offline transaction{offlineCount > 1 ? "s" : ""} waiting</span>
            <button className="btn sm" onClick={() => void syncOfflineQueue()}>
              Sync Now
            </button>
          </div>
        )}
        {online && loadError && (
          <div className="status-banner error">
            <span>{loadError}</span>
            <button className="btn sm" onClick={() => void loadData(month)}>
              Retry
            </button>
          </div>
        )}
        {content}
      </main>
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
            aria-current={navTab === id ? "page" : undefined}
            onClick={() => {
              setAddMode(null);
              setDraftOverride(null);
              setEditingTx(null);
              setTab(id);
              navigateTop();
            }}
          >
            <span>{ico}</span>
            {label}
          </button>
        ))}
      </nav>
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
