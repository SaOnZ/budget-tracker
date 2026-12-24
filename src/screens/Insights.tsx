import { useMemo, useState } from "react";
import type { InsightsData } from "../api.ts";
import { DailyBarChart, type DayPoint } from "../charts.tsx";
import {
  CATEGORIES,
  formatMonthLabel,
  nowMY,
  rm,
  walletOf,
  type Transaction,
  type WalletDef,
} from "../core.ts";

export function Insights({
  insights,
  wallets,
  transactions,
}: {
  insights: InsightsData | null;
  wallets: WalletDef[];
  transactions: Transaction[];
}) {
  const [range, setRange] = useState<7 | 14>(7);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [openCat, setOpenCat] = useState<string | null>(null);

  const dayPoints = useMemo<DayPoint[]>(() => {
    if (!insights) return [];
    const anchorDate = insights.month === nowMY().month ? nowMY().date : `${insights.month}-28`;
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
  }, [insights, range]);

  if (!insights) {
    return <div className="card sub">Loading insights…</div>;
  }

  const total = insights.total_sen || 1;
  const activeWallets = wallets.filter((w) => (insights.by_wallet[w.id] ?? 0) > 0);
  const sortedCats = CATEGORIES.map((c) => ({ ...c, sen: insights.by_category[c.id] ?? 0 }))
    .filter((c) => c.sen > 0)
    .sort((a, b) => b.sen - a.sen);

  return (
    <div>
      <div className="header" style={{ marginBottom: 8 }}>
        <h1>Insights</h1>
        <span className="tag src">{formatMonthLabel(insights.month)}</span>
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
          <div className="seg" style={{ width: 112 }}>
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

      <h2>Category Breakdown</h2>
      {sortedCats.length === 0 ? (
        <div className="card sub">No categorized transactions yet.</div>
      ) : (
        sortedCats.map((c) => {
          const pct = Math.round((c.sen / total) * 100);
          const isOpen = openCat === c.id;
          const items = isOpen ? transactions.filter((t) => t.category === c.id) : [];
          return (
            <div
              key={c.id}
              className="card tight"
              style={{ cursor: "pointer" }}
              onClick={() => setOpenCat(isOpen ? null : c.id)}
            >
              <div className="row">
                <span className="row-start">
                  <span style={{ fontSize: 18 }}>{c.icon}</span>
                  <b>{c.name}</b>
                </span>
                <span className="num">
                  <b>{rm(c.sen)}</b> <span className="small">{pct}%</span>
                </span>
              </div>
              <div className="bar">
                <i style={{ width: `${pct}%`, background: c.color }} />
              </div>
              {isOpen && (
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
                  {items.map((i) => (
                    <div key={i.id} className="row small" style={{ margin: "4px 0" }}>
                      <span>
                        {i.merchant} • {walletOf(i.wallet, wallets).short}
                      </span>
                      <b className="num">{rm(i.amount_sen)}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}

      <h2>Past Months vs Limit</h2>
      <div className="card tight">
        {insights.past_months.map((m) => {
          const pct = insights.budget_sen > 0 ? Math.round((m.total_sen / insights.budget_sen) * 100) : 0;
          return (
            <div key={m.month} style={{ margin: "8px 0" }}>
              <div className="row" style={{ fontSize: 13 }}>
                <b>{formatMonthLabel(m.month)}</b>
                <span className={`num ${pct > 100 ? "status-warn" : "small"}`}>
                  {rm(m.total_sen)} ({pct}%)
                </span>
              </div>
              <div className="bar">
                <i
                  style={{
                    width: `${Math.min(100, pct)}%`,
                    background: pct > 100 ? "var(--danger)" : "var(--acc)",
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
