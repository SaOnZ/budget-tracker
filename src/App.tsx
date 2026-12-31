import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, type InsightsData, type SettingsData } from "./api.ts";
import {
  WALLETS,
  formatMonthLabel,
  nowMY,
  type CategoryBudgets,
  type MerchantRule,
  type RecurringBill,
  type SavingsGoal,
  type Transaction,
  type TransactionInput,
  type TxType,
  type WalletDef,
} from "./core.ts";
import { BottomSheet } from "./motion.tsx";
import { flushOfflineQueue, getOfflineQueue } from "./offline.ts";
import { Add } from "./screens/Add.tsx";
import { AiChat, type ChatMessage } from "./screens/AiChat.tsx";
import { Home } from "./screens/Home.tsx";
import { Insights } from "./screens/Insights.tsx";
import { Login } from "./screens/Login.tsx";
import { Savings } from "./screens/Savings.tsx";
import { Setup } from "./screens/Setup.tsx";
import { TransactionDetail } from "./screens/TransactionDetail.tsx";

type Tab = "home" | "insights" | "savings" | "ai" | "setup";

interface ToastState {
  msg: string;
  actionLabel?: string;
  onAction?: () => void;
}

const welcomeMessage = (m: string): ChatMessage => ({
  role: "ai",
  text: `Hi! I'm connected to your ${formatMonthLabel(m)} Cash Flow, Wallet Balances, Net Worth, and Savings Goals (PII stripped before any cloud AI call).`,
});

export function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [hasPasskeys, setHasPasskeys] = useState(false);
  const [loginNotice, setLoginNotice] = useState("");

  const [tab, setTab] = useState<Tab>("home");
  const [prevTab, setPrevTab] = useState<Tab>("home");
  const [addMode, setAddMode] = useState<"hub" | "receipt" | "text" | "manual" | "confirm" | null>(null);
  const [addType, setAddType] = useState<TxType>("expense");
  const [addGoalId, setAddGoalId] = useState<string | null>(null);
  const [draftOverride, setDraftOverride] = useState<TransactionInput | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [month, setMonth] = useState(() => nowMY().month);
  const [wallets, setWallets] = useState<WalletDef[]>(WALLETS);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [insights, setInsights] = useState<InsightsData | null>(null);
  const [rules, setRules] = useState<MerchantRule[]>([]);
  const [categoryBudgets, setCategoryBudgets] = useState<CategoryBudgets>({});
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);
  const [settings, setSettings] = useState<SettingsData>({
    monthly_budget_sen: 250000,
    ai_confirm_write: true,
    auto_log_income: true,
    auto_log_transfers: true,
  });

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [toast, setToast] = useState<ToastState | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => [welcomeMessage(nowMY().month)]);

  const lastSyncRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDeletesRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const showToast = useCallback(
    (msg: string, opts?: { actionLabel?: string; onAction?: () => void; duration?: number }) => {
      setToast({ msg, actionLabel: opts?.actionLabel, onAction: opts?.onAction });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToast(null), opts?.duration ?? 2600);
    },
    []
  );

  const loadData = useCallback(
    async (targetMonth: string, opts: { silent?: boolean } = {}) => {
      if (!opts.silent) setLoading(true);
      setLoadError("");
      try {
        const [wList, gList, txs, ins, set, rList, cBud, recList] = await Promise.all([
          api.listWallets(),
          api.listGoals(),
          api.listTx(targetMonth),
          api.insights(targetMonth),
          api.getSettings(),
          api.listRules(),
          api.listCategoryBudgets(),
          api.listRecurring(),
        ]);
        setWallets(wList);
        setGoals(gList);
        const pendingIds = pendingDeletesRef.current;
        setTransactions(pendingIds.size ? txs.filter((t) => !pendingIds.has(t.id)) : txs);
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

  const syncOfflineQueue = useCallback(async () => {
    const q = getOfflineQueue();
    if (q.length === 0) {
      setOfflineCount(0);
      return;
    }
    const { synced, remaining } = await flushOfflineQueue((tx) => api.createTx(tx));
    setOfflineCount(remaining);
    if (synced > 0) {
      showToast(`Synced ${synced} offline item${synced > 1 ? "s" : ""}!`);
      void loadData(month, { silent: true });
    }
  }, [loadData, month, showToast]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void syncOfflineQueue();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [syncOfflineQueue]);

  useEffect(() => {
    api
      .authStatus()
      .then((s) => {
        setAuthed(s.authenticated);
        setHasPasskeys(s.hasPasskeys);
      })
      .catch(() => {
        setAuthed(false);
        setHasPasskeys(false);
      })
      .finally(() => setAuthReady(true));
  }, []);

  useEffect(() => {
    if (authed) void loadData(month);
  }, [authed, month, loadData]);

  useEffect(() => {
    if (!authed) return;
    const maybeSync = () => {
      if (document.visibilityState === "visible" && Date.now() - lastSyncRef.current > 20_000) {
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

  function switchTab(next: Tab) {
    if (next === tab) return;
    setPrevTab(tab);
    setTab(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openAdd(
    mode: "hub" | "receipt" | "text" | "manual" | "confirm" = "manual",
    txType: TxType = "expense",
    goalId: string | null = null,
    draft: TransactionInput | null = null
  ) {
    setEditingTx(null);
    setDraftOverride(draft);
    setAddType(draft?.tx_type ?? txType);
    setAddGoalId(goalId);
    setAddMode(mode);
  }

  function handleDuplicateFromTx(tx: Transaction) {
    const my = nowMY();
    openAdd("confirm", tx.tx_type ?? "expense", tx.goal_id, {
      tx_type: tx.tx_type ?? "expense",
      tx_date: my.date,
      tx_time: my.time,
      amount_sen: tx.amount_sen,
      reimbursed_sen: 0,
      wallet: tx.wallet,
      to_wallet: tx.to_wallet,
      goal_id: tx.goal_id,
      category: tx.category,
      merchant: tx.merchant,
      note: tx.note,
      source: "manual",
    });
  }

  function handleSwipeDelete(tx: Transaction) {
    setTransactions((prev) => prev.filter((item) => item.id !== tx.id));
    const timer = setTimeout(async () => {
      pendingDeletesRef.current.delete(tx.id);
      try {
        await api.deleteTx(tx.id);
        void loadData(month, { silent: true });
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : "Could not delete entry");
        void loadData(month, { silent: true });
      }
    }, 4500);
    pendingDeletesRef.current.set(tx.id, timer);

    showToast(`Deleted "${tx.merchant}"`, {
      duration: 4500,
      actionLabel: "Undo",
      onAction: () => {
        const pending = pendingDeletesRef.current.get(tx.id);
        if (pending) {
          clearTimeout(pending);
          pendingDeletesRef.current.delete(tx.id);
        }
        setToast(null);
        setTransactions((prev) =>
          [...prev, tx].sort((a, b) =>
            `${b.tx_date} ${b.tx_time}`.localeCompare(`${a.tx_date} ${a.tx_time}`)
          )
        );
      },
    });
  }

  async function handleLogout() {
    try {
      await api.logout();
    } finally {
      for (const timer of pendingDeletesRef.current.values()) clearTimeout(timer);
      pendingDeletesRef.current.clear();
      setAuthed(false);
      setTransactions([]);
      setInsights(null);
      setGoals([]);
      setAddMode(null);
      setEditingTx(null);
      setTab("home");
      setLoginNotice("");
      setChatMessages([welcomeMessage(nowMY().month)]);
    }
  }

  if (!authReady) {
    return (
      <div className="login-wrap">
        <div className="spinner" />
        <p className="small">Opening DuitLog…</p>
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

  const spendableSen = insights?.spendable_sen ?? wallets
    .filter((w) => (w.account_group ?? "spendable") === "spendable")
    .reduce((s, w) => s + (w.balance_sen ?? 0), 0);
  const savingsWealthSen = insights?.savings_wealth_sen ?? (
    wallets.filter((w) => (w.account_group ?? "spendable") !== "spendable").reduce((s, w) => s + (w.balance_sen ?? 0), 0) +
    goals.reduce((s, g) => s + g.current_sen, 0)
  );
  const netWorthSen = insights?.net_worth_sen ?? spendableSen + savingsWealthSen;

  return (
    <div className="app-shell">
      {loading && <div className="top-progress" aria-label="Syncing" />}
      <main className={`content ${tab === "ai" ? "chat-screen" : ""}`}>
        {!online && (
          <div className="status-banner offline">
            <span>📡 Offline{offlineCount > 0 ? ` • ${offlineCount} queued to sync` : " — cached view"}</span>
          </div>
        )}
        {online && offlineCount > 0 && (
          <div className="status-banner offline">
            <span>{offlineCount} offline item{offlineCount > 1 ? "s" : ""} waiting</span>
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

        <div key={tab} className="tab-stage dir-up">
          {tab === "home" && (
            <Home
              month={month}
              budgetSen={settings.monthly_budget_sen}
              wallets={wallets}
              goals={goals}
              transactions={transactions}
              categoryBudgets={categoryBudgets}
              recurringBills={recurringBills}
              spendableSen={spendableSen}
              loading={loading}
              onRefresh={() => void loadData(month)}
              onChangeMonth={setMonth}
              onAdd={(mode = "manual", txType = "expense") => openAdd(mode, txType)}
              onOpenTx={(tx) => {
                setAddMode(null);
                setDraftOverride(null);
                setEditingTx(tx);
              }}
              onDuplicateTx={handleDuplicateFromTx}
              onDeleteTx={handleSwipeDelete}
              onPayBill={async (id) => {
                try {
                  await api.payRecurring(id, month);
                  showToast("Bill marked paid & logged!");
                  void loadData(month);
                } catch (err) {
                  showToast(err instanceof ApiError ? err.message : "Could not mark bill paid");
                }
              }}
              onOpenSavings={() => switchTab("savings")}
              onOpenSetup={() => switchTab("setup")}
            />
          )}
          {tab === "insights" && (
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
              onOpenTx={(tx) => {
                setAddMode(null);
                setEditingTx(tx);
              }}
              onOpenSetup={() => switchTab("setup")}
            />
          )}
          {tab === "savings" && (
            <Savings
              month={month}
              wallets={wallets}
              goals={goals}
              recurringBills={recurringBills}
              spendableSen={spendableSen}
              savingsWealthSen={savingsWealthSen}
              netWorthSen={netWorthSen}
              onTopUpGoal={(goalId) => openAdd("manual", "savings", goalId)}
              onTransfer={() => openAdd("manual", "transfer")}
              onPayBill={async (id) => {
                try {
                  await api.payRecurring(id, month);
                  showToast("Bill marked paid & logged!");
                  void loadData(month);
                } catch (err) {
                  showToast(err instanceof ApiError ? err.message : "Could not mark bill paid");
                }
              }}
              onRefresh={() => void loadData(month)}
              onOpenSetup={() => switchTab("setup")}
              onToast={showToast}
            />
          )}
          {tab === "ai" && (
            <AiChat
              month={month}
              wallets={wallets}
              messages={chatMessages}
              onMessagesChange={setChatMessages}
              onClearChat={() => setChatMessages([welcomeMessage(month)])}
              aiConfirmWrite={settings.ai_confirm_write}
              onEditProposal={(draft) => openAdd("confirm", draft.tx_type ?? "expense", draft.goal_id ?? null, draft)}
              onSaved={() => void loadData(month)}
              onOpenSetup={() => switchTab("setup")}
              onToast={showToast}
            />
          )}
          {tab === "setup" && (
            <Setup
              settings={settings}
              rules={rules}
              categoryBudgets={categoryBudgets}
              onSettingsChanged={(s) => {
                setSettings(s);
                void loadData(month);
              }}
              onDataChanged={() => void loadData(month)}
              onBack={() => switchTab(prevTab === "setup" ? "home" : prevTab)}
              onLogout={() => void handleLogout()}
              onToast={showToast}
            />
          )}
        </div>
      </main>

      <BottomSheet
        open={Boolean(addMode)}
        title={addMode === "confirm" ? "Review & Confirm" : "Log Money"}
        onClose={() => {
          setAddMode(null);
          setDraftOverride(null);
        }}
      >
        {addMode && (
          <Add
            initialMode={addMode === "hub" ? "manual" : addMode}
            initialType={addType}
            initialGoalId={addGoalId}
            initialDraft={draftOverride}
            wallets={wallets}
            goals={goals}
            recentTransactions={transactions}
            inSheet
            onCancel={() => {
              setAddMode(null);
              setDraftOverride(null);
            }}
            onCreateGoal={() => {
              setAddMode(null);
              switchTab("savings");
            }}
            onSaved={(txDate, keepOpen) => {
              setOfflineCount(getOfflineQueue().length);
              const savedMonth = txDate.slice(0, 7);
              if (savedMonth !== month) setMonth(savedMonth);
              else if (online) void loadData(month);
              if (!keepOpen) {
                setAddMode(null);
                setDraftOverride(null);
              }
            }}
            onToast={showToast}
          />
        )}
      </BottomSheet>

      <BottomSheet
        open={Boolean(editingTx)}
        title="Edit Entry"
        headerRight={
          editingTx ? (
            <button type="button" className="link" style={{ fontSize: 13 }} onClick={() => handleDuplicateFromTx(editingTx)}>
              ⧉ Duplicate
            </button>
          ) : null
        }
        onClose={() => setEditingTx(null)}
      >
        {editingTx && (
          <TransactionDetail
            tx={editingTx}
            wallets={wallets}
            goals={goals}
            inSheet
            onBack={() => setEditingTx(null)}
            onDuplicate={(draft) => openAdd("confirm", draft.tx_type ?? "expense", draft.goal_id ?? null, draft)}
            onChanged={() => {
              setEditingTx(null);
              void loadData(month);
            }}
            onToast={showToast}
          />
        )}
      </BottomSheet>

      <nav className="bottom-nav v2-dock" aria-label="Primary">
        <div className="dock-grid">
          <button className={`dock-tab ${tab === "home" ? "on" : ""}`} aria-current={tab === "home" ? "page" : undefined} onClick={() => switchTab("home")}>
            <span>🏠</span>Home
          </button>
          <button className={`dock-tab ${tab === "insights" ? "on" : ""}`} aria-current={tab === "insights" ? "page" : undefined} onClick={() => switchTab("insights")}>
            <span>📊</span>Flow
          </button>
          <button className="dock-plus" aria-label="Log money" onClick={() => openAdd("manual", "expense")}>
            +
          </button>
          <button className={`dock-tab ${tab === "savings" ? "on" : ""}`} aria-current={tab === "savings" ? "page" : undefined} onClick={() => switchTab("savings")}>
            <span>🏦</span>Savings
          </button>
          <button className={`dock-tab ${tab === "ai" ? "on" : ""}`} aria-current={tab === "ai" ? "page" : undefined} onClick={() => switchTab("ai")}>
            <span>✨</span>AI
          </button>
        </div>
      </nav>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast.msg}</span>
          {toast.actionLabel && toast.onAction && (
            <button type="button" className="toast-action" onClick={toast.onAction}>
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
