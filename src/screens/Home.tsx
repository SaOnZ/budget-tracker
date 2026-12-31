import { useMemo, useRef, useState, type TouchEvent } from "react";
import { BudgetRing } from "../charts.tsx";
import {
  SOURCE_LABELS,
  catOf,
  daysInMonth,
  formatMonthLabel,
  netSen,
  nowMY,
  rm,
  shiftMonth,
  walletOf,
  type CategoryBudgets,
  type RecurringBill,
  type SavingsGoal,
  type Transaction,
  type TxType,
  type WalletDef,
  type WalletId,
} from "../core.ts";
import { AnimatedRm, PullToRefresh, SkeletonList, SwipeableRow } from "../motion.tsx";

function formatDayHeading(txDate: string, today: string): string {
  if (txDate === today) return `Today • ${txDate.slice(8, 10)}/${txDate.slice(5, 7)}`;
  const d = new Date(`${txDate}T12:00:00Z`);
  return d.toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export function Home({
  month,
  budgetSen,
  wallets,
  goals,
  transactions,
  categoryBudgets,
  recurringBills,
  spendableSen,
  loading,
  onRefresh,
  onChangeMonth,
  onAdd,
  onOpenTx,
  onDuplicateTx,
  onDeleteTx,
  onPayBill,
  onOpenSavings,
  onOpenSetup,
}: {
  month: string;
  budgetSen: number;
  wallets: WalletDef[];
  goals: SavingsGoal[];
  transactions: Transaction[];
  categoryBudgets: CategoryBudgets;
  recurringBills: RecurringBill[];
  spendableSen: number;
  loading: boolean;
  onRefresh: () => void;
  onChangeMonth: (month: string) => void;
  onAdd: (initialMode?: "manual" | "receipt" | "text", txType?: TxType) => void;
  onOpenTx: (tx: Transaction) => void;
  onDuplicateTx: (tx: Transaction) => void;
  onDeleteTx: (tx: Transaction) => void;
  onPayBill: (id: string) => Promise<void>;
  onOpenSavings: () => void;
  onOpenSetup: () => void;
}) {
  const [heroMode, setHeroMode] = useState<"flow" | "budget">("flow");
  const [walletFilter, setWalletFilter] = useState<WalletId | null>(null);
  const [typeFilter, setTypeFilter] = useState<TxType | "all">("all");
  const [search, setSearch] = useState("");
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const heroTouchX = useRef<number | null>(null);

  const my = nowMY();
  const isCurrentMonth = month === my.month;

  const summary = useMemo(() => {
    let expenseSen = 0;
    let incomeSen = 0;
    let savingsSen = 0;
    for (const t of transactions) {
      const type = t.tx_type ?? "expense";
      if (type === "expense") expenseSen += netSen(t);
      else if (type === "income") incomeSen += t.amount_sen;
      else if (type === "savings") savingsSen += t.amount_sen;
    }
    const netFlowSen = incomeSen - expenseSen;
    const savingsRate = incomeSen > 0 ? Math.round((Math.max(0, netFlowSen) / incomeSen) * 100) : 0;
    return { expenseSen, incomeSen, savingsSen, netFlowSen, savingsRate };
  }, [transactions]);

  const catAlerts = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const t of transactions) {
      if ((t.tx_type ?? "expense") === "expense") {
        totals[t.category] = (totals[t.category] ?? 0) + netSen(t);
      }
    }
    return Object.entries(categoryBudgets)
      .map(([cid, cap]) => ({
        def: catOf(cid, "expense"),
        cap,
        ratio: cap > 0 ? (totals[cid] ?? 0) / cap : 0,
      }))
      .filter((x) => x.cap > 0 && x.ratio >= 0.8);
  }, [transactions, categoryBudgets]);

  const unpaidBills = useMemo(
    () => recurringBills.filter((b) => b.active && b.last_paid_month !== month),
    [recurringBills, month]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      const type = t.tx_type ?? "expense";
      if (typeFilter !== "all" && type !== typeFilter) return false;
      if (walletFilter && t.wallet !== walletFilter && t.to_wallet !== walletFilter) return false;
      if (q) {
        const wName = walletOf(t.wallet, wallets).name;
        const cName = catOf(t.category, type).name;
        const hay = `${t.merchant} ${t.note} ${cName} ${wName} ${SOURCE_LABELS[t.source] ?? t.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, walletFilter, typeFilter, search, wallets]);

  const groups = useMemo(() => {
    const out: Array<{ date: string; netSen: number; items: Transaction[] }> = [];
    for (const t of filtered) {
      let g = out.find((x) => x.date === t.tx_date);
      if (!g) {
        g = { date: t.tx_date, netSen: 0, items: [] };
        out.push(g);
      }
      g.items.push(t);
      const type = t.tx_type ?? "expense";
      if (type === "expense") g.netSen -= netSen(t);
      else if (type === "income") g.netSen += t.amount_sen;
    }
    return out;
  }, [filtered]);

  const leftSen = budgetSen - summary.expenseSen;
  const pct = budgetSen > 0 ? Math.round((summary.expenseSen / budgetSen) * 100) : 0;
  const totalDays = daysInMonth(month);
  const daysLeft = isCurrentMonth ? Math.max(1, totalDays - Number(my.date.slice(8, 10)) + 1) : 0;
  const safePerDay = leftSen > 0 && daysLeft > 0 ? Math.round(leftSen / daysLeft) : 0;
  const heroCls = heroMode === "budget" ? (pct > 100 ? "danger" : pct >= 80 ? "warn" : "") : "";

  const spendableWallets = wallets.filter((w) => (w.account_group ?? "spendable") === "spendable");

  function onHeroTouchStart(e: TouchEvent) {
    heroTouchX.current = e.touches[0].clientX;
  }
  function onHeroTouchEnd(e: TouchEvent) {
    if (heroTouchX.current === null) return;
    const dx = e.changedTouches[0].clientX - heroTouchX.current;
    heroTouchX.current = null;
    if (Math.abs(dx) > 54) {
      setOpenSwipeId(null);
      onChangeMonth(shiftMonth(month, dx < 0 ? 1 : -1));
    }
  }

  return (
    <PullToRefresh onRefresh={onRefresh} loading={loading}>
      <div>
        <div className="header" style={{ marginBottom: 8 }}>
          <div>
            <div className="small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
              DuitLog • {formatMonthLabel(month)}
            </div>
            <div className="row-start" style={{ gap: 8 }}>
              <h1>Money Flow</h1>
              {!isCurrentMonth && (
                <button className="today-pill" onClick={() => onChangeMonth(my.month)}>
                  Today
                </button>
              )}
            </div>
          </div>
          <div className="row-start" style={{ gap: 6 }}>
            <button
              className="icon-btn"
              aria-label="Previous month"
              onClick={() => onChangeMonth(shiftMonth(month, -1))}
            >
              ‹
            </button>
            <button
              className="icon-btn"
              aria-label="Next month"
              onClick={() => onChangeMonth(shiftMonth(month, 1))}
            >
              ›
            </button>
            <button className="icon-btn" aria-label="Setup & Security" onClick={onOpenSetup}>
              ⚙️
            </button>
          </div>
        </div>

        <div className={`hero ${heroCls}`} onTouchStart={onHeroTouchStart} onTouchEnd={onHeroTouchEnd}>
          <div className="row" style={{ marginBottom: 4 }}>
            <div className="seg-on-hero" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={heroMode === "flow"}
                className={heroMode === "flow" ? "on" : ""}
                onClick={() => setHeroMode("flow")}
              >
                Cash Flow
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={heroMode === "budget"}
                className={heroMode === "budget" ? "on" : ""}
                onClick={() => setHeroMode("budget")}
              >
                Budget
              </button>
            </div>
            <span className="hero-pill num">{summary.savingsRate}% saved</span>
          </div>

          {heroMode === "flow" ? (
            <>
              <div className="hero-flow-amt num">
                {summary.netFlowSen >= 0 ? "+" : "−"}
                <AnimatedRm sen={Math.abs(summary.netFlowSen)} />
              </div>
              <div className="hero-flow-sub">
                Net cash flow • Spendable <b className="num">{rm(spendableSen)}</b>
              </div>
              <div className="hero-tri">
                <div>
                  <small>Money In</small>
                  <b className="num" style={{ color: "#a7f3d0" }}>
                    +{rm(summary.incomeSen).replace(".00", "")}
                  </b>
                </div>
                <div>
                  <small>Money Out</small>
                  <b className="num" style={{ color: "#fecaca" }}>
                    −{rm(summary.expenseSen).replace(".00", "")}
                  </b>
                </div>
                <div>
                  <small>To Savings</small>
                  <b className="num" style={{ color: "#fde68a" }}>
                    {rm(summary.savingsSen).replace(".00", "")}
                  </b>
                </div>
              </div>
            </>
          ) : (
            <>
              <BudgetRing spentSen={summary.expenseSen} budgetSen={budgetSen} />
              <div className="hero-stats">
                <div>
                  <b className="num">
                    <AnimatedRm sen={Math.abs(leftSen)} />
                  </b>
                  {leftSen >= 0 ? "Left this month" : "Over budget"}
                </div>
                <div>
                  <b className="num">
                    {daysLeft > 0 ? <AnimatedRm sen={safePerDay} /> : `${transactions.length} tx`}
                  </b>
                  {daysLeft > 0 ? `Safe/day (${daysLeft}d left)` : "Activity"}
                </div>
              </div>
            </>
          )}
          <div className="hero-swipe-hint">‹ Swipe card to switch month ›</div>
        </div>

        <div className="row" style={{ margin: "6px 2px 4px" }}>
          <h2 style={{ margin: 0 }}>Wallet Balances</h2>
          <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={onOpenSavings}>
            All &amp; Reconcile ›
          </button>
        </div>
        <div className="wallet-strip">
          {spendableWallets.map((w) => (
            <button
              key={w.id}
              type="button"
              className={`wchip ${walletFilter === w.id ? "on" : ""}`}
              onClick={() => setWalletFilter(walletFilter === w.id ? null : w.id)}
            >
              <div className="row-start" style={{ gap: 5 }}>
                <span className="wdot" style={{ background: w.color }} />
                <span className="wname">{w.short}</span>
              </div>
              <span className="wbal num">
                <AnimatedRm sen={w.balance_sen ?? 0} />
              </span>
            </button>
          ))}
        </div>

        {catAlerts.length > 0 && (
          <div className="status-banner offline" style={{ marginTop: 8 }}>
            <span>
              ⚠️{" "}
              {catAlerts
                .map((a) => `${a.def.icon} ${a.def.name.split(" ")[0]} ${Math.round(a.ratio * 100)}%`)
                .join(" • ")}
            </span>
          </div>
        )}

        {unpaidBills.length > 0 && (
          <div className="card tight" style={{ marginTop: 8 }}>
            <details>
              <summary>
                <span>📅 Upcoming bills ({unpaidBills.length})</span>
                <span className="num small">
                  {rm(unpaidBills.reduce((s, b) => s + b.amount_sen, 0))}
                </span>
              </summary>
              {unpaidBills.map((b) => (
                <div key={b.id} className="audit-row">
                  <div>
                    <b>{b.name}</b>
                    <div className="small">
                      Day {b.due_day} • {walletOf(b.wallet, wallets).short} •{" "}
                      <span className="num">{rm(b.amount_sen)}</span>
                    </div>
                  </div>
                  <button className="btn alt sm" onClick={() => void onPayBill(b.id)}>
                    Paid
                  </button>
                </div>
              ))}
            </details>
          </div>
        )}

        <div className="row" style={{ margin: "12px 2px 4px" }}>
          <h2 style={{ margin: 0 }}>Activity</h2>
          <span className="small num">
            {filtered.length}
            {walletFilter || typeFilter !== "all" || search ? ` / ${transactions.length}` : ""} items
          </span>
        </div>

        <div className="search-bar" style={{ marginTop: 4 }}>
          <div className="search-input-wrap">
            <span className="search-ico" aria-hidden="true">
              🔍
            </span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search merchant, salary, transfer…"
              aria-label="Search transactions"
            />
            {search && (
              <button className="search-clear" aria-label="Clear search" onClick={() => setSearch("")}>
                ×
              </button>
            )}
          </div>
        </div>

        <div className="scroll-chips" role="group" aria-label="Filter by type" style={{ marginTop: 4 }}>
          {(
            [
              ["all", "All"],
              ["expense", "− Expense"],
              ["income", "+ Income"],
              ["transfer", "⇄ Transfer"],
              ["savings", "🎯 Savings"],
            ] as Array<[TxType | "all", string]>
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              className={`chip ${typeFilter === id ? "on" : ""}`}
              onClick={() => setTypeFilter(id)}
            >
              {lbl}
            </button>
          ))}
        </div>

        {loading && transactions.length === 0 ? (
          <SkeletonList count={4} />
        ) : groups.length === 0 ? (
          <div className="card empty-card stagger-in" style={{ marginTop: 10 }}>
            <div className="emoji">{walletFilter || typeFilter !== "all" || search ? "🔎" : "🧾"}</div>
            <b>
              {walletFilter || typeFilter !== "all" || search
                ? "No matching activity"
                : `No activity in ${formatMonthLabel(month)}`}
            </b>
            <p className="small" style={{ margin: "4px 0 12px" }}>
              {walletFilter || typeFilter !== "all" || search
                ? "Try clearing your filters or search query."
                : "Tap the + button below to log an expense, income, transfer, or savings."}
            </p>
            <div className="row-start" style={{ justifyContent: "center", gap: 8 }}>
              <button className="btn sm" onClick={() => onAdd("manual", "expense")}>
                + Log Money
              </button>
              <button className="btn alt sm" onClick={() => onAdd("receipt")}>
                📸 Receipt AI
              </button>
            </div>
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.date} className="stagger-in">
              <div className="day-head">
                <span>{formatDayHeading(g.date, my.date)}</span>
                <span className="num">
                  {g.netSen > 0 ? `+${rm(g.netSen)}` : g.netSen < 0 ? `−${rm(Math.abs(g.netSen))}` : `${g.items.length} tx`}
                </span>
              </div>
              {g.items.map((t) => {
                const type = t.tx_type ?? "expense";
                const w = walletOf(t.wallet, wallets);
                const c = catOf(t.category, type);
                const sign = type === "income" ? "+" : type === "transfer" ? "⇄ " : type === "savings" ? "" : "−";
                const displaySen = type === "expense" ? netSen(t) : t.amount_sen;
                const tagCls = type === "income" ? "inc" : type === "transfer" ? "trf" : type === "savings" ? "sav" : "";
                const goalObj = type === "savings" && t.goal_id ? goals.find((gl) => gl.id === t.goal_id) : null;
                const walletLabel =
                  type === "transfer" && t.to_wallet
                    ? `${w.short} → ${walletOf(t.to_wallet, wallets).short}`
                    : type === "savings" && goalObj
                    ? `${w.short} → ${goalObj.icon}`
                    : w.short;
                return (
                  <SwipeableRow
                    key={t.id}
                    id={t.id}
                    openId={openSwipeId}
                    onOpenChange={setOpenSwipeId}
                    onTap={() => onOpenTx(t)}
                    onDuplicate={() => onDuplicateTx(t)}
                    onDelete={() => onDeleteTx(t)}
                  >
                    <div className="tx" role="button" tabIndex={0}>
                      <div className={`tx-ico ${type}`}>{c.icon}</div>
                      <div className="tx-mid">
                        <div className="tx-title">{t.merchant}</div>
                        <div className="tx-meta">
                          <span className={`tag ${tagCls}`}>
                            <i
                              className="wdot"
                              style={{ background: w.color, width: 7, height: 7, marginRight: 3, verticalAlign: "middle" }}
                            />
                            {walletLabel}
                          </span>
                          <span className="tag src">{SOURCE_LABELS[t.source] ?? t.source}</span>
                          {type === "expense" && (t.reimbursed_sen ?? 0) > 0 && <span className="tag">Split</span>}
                          <span className="small">{t.tx_time}</span>
                        </div>
                      </div>
                      <div className={`tx-amt num ${type}`}>
                        {sign}
                        {rm(displaySen).replace("RM ", "RM\u00a0")}
                        {type === "expense" && (t.reimbursed_sen ?? 0) > 0 && (
                          <div className="small" style={{ fontWeight: 500, fontSize: 10, textAlign: "right" }}>
                            of {rm(t.amount_sen)}
                          </div>
                        )}
                      </div>
                    </div>
                  </SwipeableRow>
                );
              })}
            </div>
          ))
        )}

        {transactions.length > 0 && (
          <div className="small" style={{ textAlign: "center", marginTop: 10, opacity: 0.7 }}>
            Tip: Swipe left on any row to Copy or Delete
          </div>
        )}
      </div>
    </PullToRefresh>
  );
}
