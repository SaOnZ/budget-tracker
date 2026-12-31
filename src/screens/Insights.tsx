import { useMemo, useState } from "react";
import type { InsightsData } from "../api.ts";
import { CashFlowChart, DailyBarChart, type DayPoint } from "../charts.tsx";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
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
  onOpenSetup,
}: {
  month: string;
  insights: InsightsData | null;
  wallets: WalletDef[];
  transactions: Transaction[];
  categoryBudgets: CategoryBudgets;
  onSaveCategoryBudget: (category: CategoryId, limitSen: number) => Promise<void>;
  onChangeMonth: (month: string) => void;
  onOpenTx: (tx: Transaction) => void;
  onOpenSetup: () => void;
}) {
  const [range, setRange] = useState<7 | 14>(7);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedCfMonth, setSelectedCfMonth] = useState(month);
  const [flowSeg, setFlowSeg] = useState<"expenses" | "income" | "wallets">("expenses");
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [capInput, setCapInput] = useState("");
  const my = nowMY();
  const isCurrentMonth = month === my.month;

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

  if (!insights) {
    return (
      <div className="card empty-card">
        <div className="spinner" />
        <p className="small">Loading cash flow…</p>
      </div>
    );
  }

  const totalExp = insights.expense_sen || 1;
  const totalInc = insights.income_sen || 1;
  const sortedExpCats = CATEGORIES.map((c) => ({ ...c, sen: insights.by_category[c.id] ?? 0 }))
    .filter((c) => c.sen > 0)
    .sort((a, b) => b.sen - a.sen);
  const sortedIncCats = INCOME_CATEGORIES.map((c) => ({ ...c, sen: insights.by_income_category?.[c.id] ?? 0 }))
    .filter((c) => c.sen > 0)
    .sort((a, b) => b.sen - a.sen);
  const activeWallets = wallets.filter((w) => (insights.by_wallet[w.id] ?? 0) > 0);

  return (
    <div>
      <div className="header" style={{ marginBottom: 10 }}>
        <div>
          <div className="small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Analytics • {formatMonthLabel(month)}
          </div>
          <div className="row-start" style={{ gap: 8 }}>
            <h1>Cash Flow</h1>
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
              const next = shiftMonth(month, -1);
              setSelectedCfMonth(next);
              setSelectedDay(null);
              onChangeMonth(next);
            }}
          >
            ‹
          </button>
          <button
            className="icon-btn"
            aria-label="Next month"
            onClick={() => {
              const next = shiftMonth(month, 1);
              setSelectedCfMonth(next);
              setSelectedDay(null);
              onChangeMonth(next);
            }}
          >
            ›
          </button>
          <button className="icon-btn" aria-label="Setup & Security" onClick={onOpenSetup}>
            ⚙️
          </button>
        </div>
      </div>

      <div className="card">
        <div className="row">
          <div>
            <div className="small">Net Cash Flow</div>
            <div
              style={{
                fontSize: 24,
                fontWeight: 800,
                color: insights.net_flow_sen >= 0 ? "var(--inc)" : "var(--exp)",
              }}
              className="num"
            >
              {insights.net_flow_sen >= 0 ? "+" : "−"}
              <AnimatedRm sen={Math.abs(insights.net_flow_sen)} />
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="small">Savings Rate</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "var(--sav)" }} className="num">
              {insights.savings_rate_pct}%
            </div>
          </div>
        </div>
        <div className="bar" style={{ height: 9 }}>
          <i
            style={{
              width: `${Math.min(100, Math.max(0, insights.savings_rate_pct))}%`,
              background: "linear-gradient(90deg, var(--inc), var(--acc))",
            }}
          />
        </div>
        <div className="row small" style={{ marginTop: 6 }}>
          <span>
            In: <b className="num" style={{ color: "var(--inc)" }}>+{rm(insights.income_sen)}</b>
          </span>
          <span>
            Out: <b className="num" style={{ color: "var(--exp)" }}>−{rm(insights.expense_sen)}</b>
          </span>
          <span>
            Saved: <b className="num" style={{ color: "var(--sav)" }}>{rm(insights.savings_sen)}</b>
          </span>
        </div>
      </div>

      <div className="card">
        <div className="row">
          <b>6-Month In vs Out</b>
          <span className="small">Tap bars to inspect</span>
        </div>
        <CashFlowChart
          months={insights.cash_flow_months ?? []}
          selectedMonth={selectedCfMonth}
          onSelect={setSelectedCfMonth}
        />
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

      <div className="seg-slide" style={{ gridTemplateColumns: "repeat(3, 1fr)", margin: "12px 0 8px" }}>
        <div
          className="seg-thumb"
          style={{
            width: "calc((100% - 6px) / 3)",
            transform: `translateX(${["expenses", "income", "wallets"].indexOf(flowSeg) * 100}%)`,
          }}
        />
        <button className={flowSeg === "expenses" ? "on" : ""} onClick={() => setFlowSeg("expenses")}>
          Expenses
        </button>
        <button className={flowSeg === "income" ? "on" : ""} onClick={() => setFlowSeg("income")}>
          Income
        </button>
        <button className={flowSeg === "wallets" ? "on" : ""} onClick={() => setFlowSeg("wallets")}>
          Wallets
        </button>
      </div>

      {flowSeg === "expenses" && (
        sortedExpCats.length === 0 ? (
          <div className="card sub" style={{ textAlign: "center" }}>
            No expenses yet this month.
          </div>
        ) : (
          sortedExpCats.map((c) => {
            const cap = categoryBudgets[c.id] ?? 0;
            const pct = Math.round((c.sen / totalExp) * 100);
            const capRatio = cap > 0 ? c.sen / cap : 0;
            const barWidth = cap > 0 ? Math.min(100, Math.round(capRatio * 100)) : pct;
            const barColor = cap > 0 ? (capRatio > 1 ? "var(--danger)" : capRatio >= 0.8 ? "var(--warn)" : c.color) : c.color;
            const isOpen = openCat === c.id;
            const items = isOpen
              ? transactions.filter((t) => (t.tx_type ?? "expense") === "expense" && t.category === c.id)
              : [];
            return (
              <div key={c.id} className="card tight">
                <div
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    if (isOpen) setOpenCat(null);
                    else {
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
        )
      )}

      {flowSeg === "income" && (
        <div className="card tight">
          {sortedIncCats.length === 0 ? (
            <div className="small" style={{ textAlign: "center", padding: 12 }}>
              No income logged yet this month.
            </div>
          ) : (
            sortedIncCats.map((c) => {
              const pct = Math.round((c.sen / totalInc) * 100);
              return (
                <div key={c.id} style={{ padding: "7px 0", borderBottom: "1px solid var(--line)" }}>
                  <div className="row" style={{ fontSize: 13 }}>
                    <span>
                      {c.icon} <b>{c.name}</b>
                    </span>
                    <span className="num">
                      <b style={{ color: "var(--inc)" }}>+{rm(c.sen)}</b> <span className="small">({pct}%)</span>
                    </span>
                  </div>
                  <div className="bar">
                    <i style={{ width: `${pct}%`, background: c.color }} />
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {flowSeg === "wallets" && (
        <div className="card tight">
          {activeWallets.length === 0 ? (
            <div className="small" style={{ textAlign: "center", padding: 12 }}>
              No wallet spending yet this month.
            </div>
          ) : (
            activeWallets.map((w) => {
              const sen = insights.by_wallet[w.id] ?? 0;
              const pct = Math.round((sen / totalExp) * 100);
              return (
                <div key={w.id} style={{ padding: "7px 0", borderBottom: "1px solid var(--line)" }}>
                  <div className="row" style={{ fontSize: 13 }}>
                    <span className="row-start" style={{ gap: 7 }}>
                      <i className="wdot" style={{ background: w.color }} />
                      <b>{w.name}</b>
                    </span>
                    <span className="num">
                      <b>{rm(sen)}</b> <span className="small">({pct}%)</span>
                    </span>
                  </div>
                  <div className="bar">
                    <i style={{ width: `${pct}%`, background: w.color }} />
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
