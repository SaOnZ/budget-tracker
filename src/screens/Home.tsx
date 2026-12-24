import { useMemo, useRef, useState, type TouchEvent } from "react";
import { BudgetRing } from "../charts.tsx";
import {
  CATEGORIES,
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
  type CategoryId,
  type RecurringBill,
  type Transaction,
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
  transactions,
  categoryBudgets,
  recurringBills,
  loading,
  onRefresh,
  onChangeMonth,
  onAdd,
  onOpenTx,
  onDuplicateTx,
  onDeleteTx,
  onPayBill,
  onManageWallets,
}: {
  month: string;
  budgetSen: number;
  wallets: WalletDef[];
  transactions: Transaction[];
  categoryBudgets: CategoryBudgets;
  recurringBills: RecurringBill[];
  loading: boolean;
  onRefresh: () => void;
  onChangeMonth: (month: string) => void;
  onAdd: (initialMode?: "manual" | "receipt" | "text") => void;
  onOpenTx: (tx: Transaction) => void;
  onDuplicateTx: (tx: Transaction) => void;
  onDeleteTx: (tx: Transaction) => void;
  onPayBill: (id: string) => Promise<void>;
  onManageWallets: () => void;
}) {
  const [walletFilter, setWalletFilter] = useState<WalletId | null>(null);
  const [catFilter, setCatFilter] = useState<CategoryId | null>(null);
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const heroTouchX = useRef<number | null>(null);

  const my = nowMY();
  const isCurrentMonth = month === my.month;

  const spentSen = useMemo(
    () => transactions.reduce((sum, t) => sum + netSen(t), 0),
    [transactions]
  );

  const walletTotals = useMemo(() => {
    const map: Record<string, number> = {};
    for (const w of wallets) map[w.id] = 0;
    for (const t of transactions) map[t.wallet] = (map[t.wallet] ?? 0) + netSen(t);
    return map;
  }, [transactions, wallets]);

  const catAlerts = useMemo(() => {
    const catTotals: Record<string, number> = {};
    for (const t of transactions) catTotals[t.category] = (catTotals[t.category] ?? 0) + netSen(t);
    return CATEGORIES.map((c) => {
      const cap = categoryBudgets[c.id] ?? 0;
      const spent = catTotals[c.id] ?? 0;
      const ratio = cap > 0 ? spent / cap : 0;
      return { ...c, cap, spent, ratio };
    }).filter((x) => x.cap > 0 && x.ratio >= 0.8);
  }, [transactions, categoryBudgets]);

  const unpaidBills = useMemo(
    () => recurringBills.filter((b) => b.active && b.last_paid_month !== month),
    [recurringBills, month]
  );
  const committedSen = useMemo(() => unpaidBills.reduce((s, b) => s + b.amount_sen, 0), [unpaidBills]);

  const visibleWallets = useMemo(
    () => wallets.filter((w) => w.primary || (walletTotals[w.id] ?? 0) > 0),
    [wallets, walletTotals]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (walletFilter && t.wallet !== walletFilter) return false;
      if (catFilter && t.category !== catFilter) return false;
      if (q) {
        const hay = `${t.merchant} ${t.note} ${catOf(t.category).name} ${walletOf(t.wallet, wallets).name} ${SOURCE_LABELS[t.source] ?? t.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, walletFilter, catFilter, search, wallets]);

  const groups = useMemo(() => {
    const out: Array<{ date: string; totalSen: number; items: Transaction[] }> = [];
    for (const t of filtered) {
      let g = out.find((x) => x.date === t.tx_date);
      if (!g) {
        g = { date: t.tx_date, totalSen: 0, items: [] };
        out.push(g);
      }
      g.items.push(t);
      g.totalSen += netSen(t);
    }
    return out;
  }, [filtered]);

  const hasFilters = Boolean(walletFilter || catFilter || search.trim());
  const clearFilters = () => {
    setWalletFilter(null);
    setCatFilter(null);
    setSearch("");
  };

  const leftSen = budgetSen - spentSen;
  const pct = budgetSen > 0 ? Math.round((spentSen / budgetSen) * 100) : 0;
  const totalDays = daysInMonth(month);
  const daysLeft = isCurrentMonth ? Math.max(1, totalDays - Number(my.date.slice(8, 10)) + 1) : 0;
  const safePerDay = leftSen > 0 && daysLeft > 0 ? Math.round(leftSen / daysLeft) : 0;
  const heroCls = pct > 100 ? "danger" : pct >= 80 ? "warn" : "";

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
        <div className="header">
          <div>
            <div className="small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
              DuitLog • Spending
            </div>
            <div className="row-start" style={{ gap: 8 }}>
              <h1>{formatMonthLabel(month)}</h1>
              {!isCurrentMonth && (
                <button className="today-pill" onClick={() => onChangeMonth(my.month)}>
                  Today
                </button>
              )}
            </div>
          </div>
          <div className="row-start" style={{ gap: 6 }}>
            <button
              className={`icon-btn ${loading ? "spin" : ""}`}
              aria-label="Refresh"
              disabled={loading}
              onClick={onRefresh}
              title="Refresh spending"
            >
              ↻
            </button>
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
          </div>
        </div>

        <div
          className={`hero ${heroCls}`}
          onTouchStart={onHeroTouchStart}
          onTouchEnd={onHeroTouchEnd}
        >
          <BudgetRing spentSen={spentSen} budgetSen={budgetSen} />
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
              {daysLeft > 0 ? `Safe/day (${daysLeft}d left)` : "Transactions"}
            </div>
          </div>
          <div className="hero-swipe-hint">‹ Swipe card to switch month ›</div>
        </div>

        <div className="row" style={{ margin: "6px 2px 6px" }}>
          <h2 style={{ margin: 0 }}>Wallets (Tap to filter)</h2>
          <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={onManageWallets}>
            + Manage
          </button>
        </div>
        <div className="wallets">
          {visibleWallets.map((w) => (
            <button
              key={w.id}
              className={`wcard ${walletFilter === w.id ? "active" : ""}`}
              onClick={() => setWalletFilter(walletFilter === w.id ? null : w.id)}
            >
              <div className="row-start" style={{ gap: 6 }}>
                <span className="wdot" style={{ background: w.color }} />
                <span className="wname">{w.name}</span>
              </div>
              <div className="wamt num">
                <AnimatedRm sen={walletTotals[w.id] ?? 0} />
              </div>
            </button>
          ))}
        </div>

        <button className="btn" onClick={() => onAdd("manual")}>
          + Log Spending
        </button>
        <div className="quick-row">
          <button className="pill-btn" onClick={() => onAdd("receipt")}>
            📸 Screenshot AI
          </button>
          <button className="pill-btn" onClick={() => onAdd("text")}>
            💬 Quick Text AI
          </button>
        </div>

        {catAlerts.length > 0 && (
          <div className="status-banner offline" style={{ marginTop: 10 }}>
            <span>
              ⚠️{" "}
              {catAlerts
                .map((a) => `${a.icon} ${a.name.split(" ")[0]} ${Math.round(a.ratio * 100)}%`)
                .join(" • ")}
            </span>
          </div>
        )}

        {unpaidBills.length > 0 && (
          <div className="card tight" style={{ marginTop: 10 }}>
            <details>
              <summary>
                <span>📅 Upcoming bills ({unpaidBills.length})</span>
                <span className="num small">{rm(committedSen)}</span>
              </summary>
              <div className="small" style={{ marginBottom: 6 }}>
                Free after bills: <b className="num">{rm(leftSen - committedSen)}</b>
              </div>
              {unpaidBills.map((b) => (
                <div key={b.id} className="audit-row">
                  <div>
                    <b>{b.name}</b>
                    <div className="small">
                      Day {b.due_day} • {walletOf(b.wallet, wallets).short} • <span className="num">{rm(b.amount_sen)}</span>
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

        <div className="row" style={{ margin: "18px 4px 4px" }}>
          <h2 style={{ margin: 0 }}>Recent Spending</h2>
          <span className="small num">
            {filtered.length}
            {hasFilters ? ` / ${transactions.length}` : ""} tx
          </span>
        </div>

        {transactions.length > 0 && (
          <>
            <div className="search-bar">
              <div className="search-input-wrap">
                <span className="search-ico" aria-hidden="true">
                  🔍
                </span>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search merchant, note…"
                  aria-label="Search transactions"
                />
                {search && (
                  <button
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => setSearch("")}
                  >
                    ×
                  </button>
                )}
              </div>
              <button
                className={`filter-toggle ${showFilters || catFilter ? "on" : ""}`}
                onClick={() => setShowFilters((v) => !v)}
              >
                {catFilter ? catOf(catFilter).icon : "Filter"}
              </button>
            </div>

            {(showFilters || catFilter) && (
              <div className="scroll-chips" role="group" aria-label="Filter by category">
                <button
                  className={`chip ${catFilter === null ? "on" : ""}`}
                  onClick={() => setCatFilter(null)}
                >
                  All
                </button>
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    className={`chip ${catFilter === c.id ? "on" : ""}`}
                    onClick={() => setCatFilter(catFilter === c.id ? null : c.id)}
                  >
                    {c.icon} {c.name.split(" ")[0]}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {hasFilters && (
          <div className="row-start" style={{ flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {walletFilter && (
              <div className="filter-pill" style={{ margin: 0 }}>
                {walletOf(walletFilter, wallets).name}
                <button aria-label="Clear wallet filter" onClick={() => setWalletFilter(null)}>
                  ×
                </button>
              </div>
            )}
            {catFilter && (
              <div className="filter-pill" style={{ margin: 0 }}>
                {catOf(catFilter).icon} {catOf(catFilter).name}
                <button aria-label="Clear category filter" onClick={() => setCatFilter(null)}>
                  ×
                </button>
              </div>
            )}
            <button className="link" style={{ fontSize: 12 }} onClick={clearFilters}>
              Clear all
            </button>
          </div>
        )}

        {loading && transactions.length === 0 ? (
          <SkeletonList count={4} />
        ) : groups.length === 0 ? (
          <div className="card empty-card stagger-in" style={{ marginTop: 10 }}>
            {hasFilters ? (
              <>
                <div className="emoji">🔎</div>
                <b>No matching spending</b>
                <p className="small" style={{ margin: "4px 0 10px" }}>
                  Try a different keyword or clear your filters.
                </p>
                <button className="btn alt sm" style={{ margin: "0 auto" }} onClick={clearFilters}>
                  Clear Filters
                </button>
              </>
            ) : (
              <>
                <div className="emoji">🧾</div>
                <b>No spending logged in {formatMonthLabel(month)}</b>
                <p className="small" style={{ margin: "4px 0 12px" }}>
                  Double-tap your iPhone or tap below to log your first expense.
                </p>
                <div className="row-start" style={{ justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn sm" onClick={() => onAdd("manual")}>
                    + Manual
                  </button>
                  <button className="btn alt sm" onClick={() => onAdd("receipt")}>
                    📸 Receipt
                  </button>
                  <button className="btn alt sm" onClick={() => onAdd("text")}>
                    💬 Text
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.date} className="stagger-in">
              <div className="day-head">
                <span>{formatDayHeading(g.date, my.date)}</span>
                <span className="num">{rm(g.totalSen)}</span>
              </div>
              {g.items.map((t) => {
                const w = walletOf(t.wallet, wallets);
                const c = catOf(t.category);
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
                      <div className="tx-ico">{c.icon}</div>
                      <div className="tx-mid">
                        <div className="tx-title">{t.merchant}</div>
                        <div className="tx-meta">
                          <span className="tag">
                            <i
                              className="wdot"
                              style={{ background: w.color, width: 7, height: 7, marginRight: 3, verticalAlign: "middle" }}
                            />
                            {w.short}
                          </span>
                          <span className="tag src">{SOURCE_LABELS[t.source] ?? t.source}</span>
                          {(t.reimbursed_sen ?? 0) > 0 && <span className="tag">Split</span>}
                          <span className="small">{t.tx_time}</span>
                        </div>
                      </div>
                      <div className="tx-amt num">
                        −{rm(netSen(t)).replace("RM ", "RM\u00a0")}
                        {(t.reimbursed_sen ?? 0) > 0 && (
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

        {transactions.length >= 4 && (
          <button className="fab" aria-label="Quick log spending" onClick={() => onAdd("manual")}>
            +
          </button>
        )}
      </div>
    </PullToRefresh>
  );
}
