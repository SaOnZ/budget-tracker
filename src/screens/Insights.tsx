import { useMemo, useRef, useState, type TouchEvent } from "react";
import type { InsightsData } from "../api.ts";
import { DailyBarChart, type DayPoint } from "../charts.tsx";
import {
  CATEGORIES,
  daysInMonth,
  formatMonthLabel,
  netSen,
  nowMY,
  rm,
  shiftMonth,
  walletOf,
  type CategoryBudgets,
  type CategoryId,
  type Transaction,
  type WalletDef,
} from "../core.ts";
import { AnimatedRm } from "../motion.tsx";

export function Insights({
  month,
  insights,
  wallets,
  transactions,
  categoryBudgets,
  onSaveCategoryBudget,
  onChangeMonth,
  onOpenTx,
}: {
  month: string;
  insights: InsightsData | null;
  wallets: WalletDef[];
  transactions: Transaction[];
  categoryBudgets: CategoryBudgets;
  onSaveCategoryBudget: (category: CategoryId, limitSen: number) => Promise<void>;
  onChangeMonth: (month: string) => void;
  onOpenTx: (tx: Transaction) => void;
}) {
  const [range, setRange] = useState<7 | 14>(7);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [capInput, setCapInput] = useState("");
  const touchXRef = useRef<number | null>(null);
  const my = nowMY();
  const isCurrentMonth = month === my.month;

  function onSwipeStart(e: TouchEvent) {
    touchXRef.current = e.touches[0].clientX;
  }
  function onSwipeEnd(e: TouchEvent) {
    if (touchXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchXRef.current;
    touchXRef.current = null;
    if (Math.abs(dx) > 54) {
      setSelectedDay(null);
      onChangeMonth(shiftMonth(month, dx < 0 ? 1 : -1));
    }
  }

  const dayPoints = useMemo<DayPoint[]>(() => {
    if (!insights) return [];
    const anchorDate = insights.month === my.month ? my.date : `${insights.month}-${daysInMonth(insights.month)}`;
    const out: DayPoint[] = [];
    for (let i = range - 1; i >= 0; i--) {
      const d = new Date(`${anchorDate}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - i);
      const iso = d.toISOString().slice(0, 10);
      out.push({
        iso,
        label: String(d.getUTCDate()),
        nice: d.toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }),
        sen: insights.daily[iso] ?? 0,
      });
    }
    return out;
  }, [insights, range, my.month, my.date]);

  const elapsedDays = isCurrentMonth ? Math.max(1, Number(my.date.slice(8, 10))) : daysInMonth(month);
  const largestSen = useMemo(
    () => transactions.reduce((m, t) => Math.max(m, netSen(t)), 0),
    [transactions]
  );

  if (!insights) {
    return (
      <div className="card empty-card">
        <div className="spinner" />
        <p className="small">Loading insights…</p>
      </div>
    );
  }

  const total = insights.total_sen || 1;
  const avgPerDaySen = Math.round(insights.total_sen / elapsedDays);
  const activeWallets = wallets.filter((w) => (insights.by_wallet[w.id] ?? 0) > 0);
  const sortedCats = CATEGORIES.map((c) => ({ ...c, sen: insights.by_category[c.id] ?? 0 }))
    .filter((c) => c.sen > 0)
    .sort((a, b) => b.sen - a.sen);

  return (
    <div>
      <div className="header" style={{ marginBottom: 10 }}>
        <div>
          <div className="small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Insights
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
            className="icon-btn"
            aria-label="Previous month"
            onClick={() => {
              setSelectedDay(null);
              onChangeMonth(shiftMonth(month, -1));
            }}
          >
            ‹
          </button>
          <button
            className="icon-btn"
            aria-label="Next month"
            onClick={() => {
              setSelectedDay(null);
              onChangeMonth(shiftMonth(month, 1));
            }}
          >
            ›
          </button>
        </div>
      </div>

      <div className="kpi-strip" onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd}>
        <div className="kpi">
          <b className="num"><AnimatedRm sen={avgPerDaySen} /></b>
          <small>Avg / day</small>
        </div>
        <div className="kpi">
          <b className="num"><AnimatedRm sen={largestSen} /></b>
          <small>Largest tx</small>
        </div>
        <div className="kpi">
          <b className="num">{insights.tx_count}</b>
          <small>Transactions</small>
        </div>
      </div>

      <div className="card">
        <div className="row">
          <b>By Wallet</b>
          <span className="num small">{rm(insights.total_sen)}</span>
        </div>
        <div className="stack">
          {activeWallets.map((w) => (
            <i
              key={w.id}
              style={{
                width: `${((insights.by_wallet[w.id] ?? 0) / total) * 100}%`,
                background: w.color,
              }}
            />
          ))}
        </div>
        {activeWallets.length === 0 ? (
          <div className="small">No spending yet this month.</div>
        ) : (
          activeWallets.map((w) => {
            const sen = insights.by_wallet[w.id] ?? 0;
            const pct = Math.round((sen / total) * 100);
            return (
              <div key={w.id} className="row" style={{ fontSize: 13, margin: "4px 0" }}>
                <span className="row-start" style={{ gap: 7 }}>
                  <i className="wdot" style={{ background: w.color }} />
                  {w.name}
                </span>
                <span className="num">
                  <b>{rm(sen)}</b> <span className="small">({pct}%)</span>
                </span>
              </div>
            );
          })
        )}
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 6 }}>
          <b>Daily Spending</b>
          <div className="seg-slide" style={{ gridTemplateColumns: "1fr 1fr", width: 110 }}>
            <div
              className="seg-thumb"
              style={{
                width: "calc((100% - 6px) / 2)",
                transform: `translateX(${range === 14 ? 100 : 0}%)`,
              }}
            />
            <button
              className={range === 7 ? "on" : ""}
              onClick={() => {
                setRange(7);
                setSelectedDay(null);
              }}
            >
              7d
            </button>
            <button
              className={range === 14 ? "on" : ""}
              onClick={() => {
                setRange(14);
                setSelectedDay(null);
              }}
            >
              14d
            </button>
          </div>
        </div>
        <DailyBarChart points={dayPoints} selectedIso={selectedDay} onSelect={setSelectedDay} />
      </div>

      <h2>Category Breakdown (Tap for drill-down &amp; caps)</h2>
      {sortedCats.length === 0 ? (
        <div className="card sub" style={{ textAlign: "center" }}>
          No categorized transactions yet.
        </div>
      ) : (
        sortedCats.map((c) => {
          const cap = categoryBudgets[c.id] ?? 0;
          const pct = Math.round((c.sen / total) * 100);
          const capRatio = cap > 0 ? c.sen / cap : 0;
          const barWidth = cap > 0 ? Math.min(100, Math.round(capRatio * 100)) : pct;
          const barColor = cap > 0 ? (capRatio > 1 ? "var(--danger)" : capRatio >= 0.8 ? "var(--warn)" : c.color) : c.color;
          const isOpen = openCat === c.id;
          const items = isOpen ? transactions.filter((t) => t.category === c.id) : [];
          return (
            <div key={c.id} className="card tight">
              <div
                style={{ cursor: "pointer" }}
                onClick={() => {
                  if (isOpen) {
                    setOpenCat(null);
                  } else {
                    setOpenCat(c.id);
                    setCapInput(cap > 0 ? String(Math.round(cap / 100)) : "");
                  }
                }}
              >
                <div className="row">
                  <span className="row-start">
                    <span style={{ fontSize: 18 }}>{c.icon}</span>
                    <b>{c.name}</b>
                  </span>
                  <span className="num">
                    <b>{rm(c.sen)}</b>{" "}
                    <span className="small">
                      {cap > 0 ? `/ ${rm(cap).replace(".00", "")}` : `${pct}%`} {isOpen ? "▴" : "▾"}
                    </span>
                  </span>
                </div>
                <div className="bar">
                  <i style={{ width: `${barWidth}%`, background: barColor }} />
                </div>
              </div>
              {isOpen && (
                <div style={{ marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
                  <div className="row" style={{ gap: 6, marginBottom: 8 }}>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      placeholder="Monthly cap (RM)"
                      value={capInput}
                      onChange={(e) => setCapInput(e.target.value)}
                      style={{ padding: "8px 10px" }}
                    />
                    <button
                      className="btn alt sm"
                      onClick={() => {
                        const sen = capInput.trim() ? Math.round(Number(capInput) * 100) : 0;
                        void onSaveCategoryBudget(c.id, sen);
                      }}
                    >
                      {capInput.trim() ? "Set Cap" : "Clear"}
                    </button>
                  </div>
                  {items.map((i) => (
                    <button key={i.id} className="tx-inline" onClick={() => onOpenTx(i)}>
                      <span>
                        {i.merchant} • <span className="small">{walletOf(i.wallet, wallets).short}</span>
                      </span>
                      <b className="num">{rm(netSen(i))} ›</b>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}

      <h2>Past Months vs Limit (Tap to open)</h2>
      <div className="card tight">
        {insights.past_months.map((m) => {
          const pct = insights.budget_sen > 0 ? Math.round((m.total_sen / insights.budget_sen) * 100) : 0;
          return (
            <button
              key={m.month}
              className="tx-inline"
              style={{ flexDirection: "column", alignItems: "stretch", padding: "8px 2px" }}
              onClick={() => {
                setSelectedDay(null);
                onChangeMonth(m.month);
              }}
            >
              <div className="row" style={{ fontSize: 13 }}>
                <b>{formatMonthLabel(m.month)}</b>
                <span className={`num ${pct > 100 ? "status-warn" : "small"}`}>
                  {rm(m.total_sen)} ({pct}%) ›
                </span>
              </div>
              <div className="bar" style={{ width: "100%" }}>
                <i
                  style={{
                    width: `${Math.min(100, pct)}%`,
                    background: pct > 100 ? "var(--danger)" : "var(--acc)",
                  }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
