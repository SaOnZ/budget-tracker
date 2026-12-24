import { useMemo, useState } from "react";
import { BudgetRing } from "../charts.tsx";
import {
  SOURCE_LABELS,
  catOf,
  daysInMonth,
  formatMonthLabel,
  nowMY,
  rm,
  shiftMonth,
  walletOf,
  type Transaction,
  type WalletDef,
  type WalletId,
} from "../core.ts";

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
  onChangeMonth,
  onAdd,
  onOpenTx,
  onManageWallets,
}: {
  month: string;
  budgetSen: number;
  wallets: WalletDef[];
  transactions: Transaction[];
  onChangeMonth: (month: string) => void;
  onAdd: (initialMode?: "hub" | "receipt" | "text" | "manual") => void;
  onOpenTx: (tx: Transaction) => void;
  onManageWallets: () => void;
}) {
  const [walletFilter, setWalletFilter] = useState<WalletId | null>(null);
  const my = nowMY();

  const spentSen = useMemo(
    () => transactions.reduce((sum, t) => sum + t.amount_sen, 0),
    [transactions]
  );

  const walletTotals = useMemo(() => {
    const map: Record<string, number> = {};
    for (const w of wallets) map[w.id] = 0;
    for (const t of transactions) map[t.wallet] = (map[t.wallet] ?? 0) + t.amount_sen;
    return map;
  }, [transactions, wallets]);

  const filtered = useMemo(
    () => (walletFilter ? transactions.filter((t) => t.wallet === walletFilter) : transactions),
    [transactions, walletFilter]
  );

  const groups = useMemo(() => {
    const out: Array<{ date: string; items: Transaction[] }> = [];
    for (const t of filtered) {
      let g = out.find((x) => x.date === t.tx_date);
      if (!g) {
        g = { date: t.tx_date, items: [] };
        out.push(g);
      }
      g.items.push(t);
    }
    return out;
  }, [filtered]);

  const leftSen = budgetSen - spentSen;
  const pct = budgetSen > 0 ? Math.round((spentSen / budgetSen) * 100) : 0;
  const totalDays = daysInMonth(month);
  const daysLeft = month === my.month ? Math.max(1, totalDays - Number(my.date.slice(8, 10)) + 1) : 0;
  const safePerDay = leftSen > 0 && daysLeft > 0 ? Math.round(leftSen / daysLeft) : 0;
  const heroCls = pct > 100 ? "danger" : pct >= 80 ? "warn" : "";

  return (
    <div>
      <div className="header">
        <div>
          <div className="small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
            DuitLog • Spending
          </div>
          <h1>{formatMonthLabel(month)}</h1>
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
        </div>
      </div>

      <div className={`hero ${heroCls}`}>
        <BudgetRing spentSen={spentSen} budgetSen={budgetSen} />
        <div className="hero-stats">
          <div>
            <b className="num">{rm(Math.abs(leftSen))}</b>
            {leftSen >= 0 ? "Left this month" : "Over budget"}
          </div>
          <div>
            <b className="num">{daysLeft > 0 ? rm(safePerDay) : `${transactions.length} tx`}</b>
            {daysLeft > 0 ? `Safe/day (${daysLeft}d left)` : "Transactions"}
          </div>
        </div>
      </div>

      <div className="row" style={{ margin: "6px 2px 6px" }}>
        <h2 style={{ margin: 0 }}>Wallets (Tap to filter)</h2>
        <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={onManageWallets}>
          + Manage
        </button>
      </div>
      <div className="wallets">
        {wallets.filter((w) => w.primary).map((w) => (
          <button
            key={w.id}
            className={`wcard ${walletFilter === w.id ? "active" : ""}`}
            onClick={() => setWalletFilter(walletFilter === w.id ? null : w.id)}
          >
            <div className="row-start" style={{ gap: 6 }}>
              <span className="wdot" style={{ background: w.color }} />
              <span className="wname">{w.name}</span>
            </div>
            <div className="wamt num">{rm(walletTotals[w.id] ?? 0)}</div>
          </button>
        ))}
      </div>

      <button className="btn" onClick={() => onAdd("hub")}>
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

      <div className="row" style={{ margin: "18px 4px 8px" }}>
        <h2 style={{ margin: 0 }}>Recent Spending</h2>
        <span className="small">{filtered.length} tx</span>
      </div>

      {walletFilter && (
        <div className="filter-pill">
          {walletOf(walletFilter, wallets).name}
          <button aria-label="Clear filter" onClick={() => setWalletFilter(null)}>
            ×
          </button>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="card sub" style={{ textAlign: "center" }}>
          No spending logged for {walletFilter ? walletOf(walletFilter, wallets).name : formatMonthLabel(month)} yet.
        </div>
      ) : (
        groups.map((g) => (
          <div key={g.date}>
            <div className="small" style={{ fontWeight: 700, margin: "8px 4px 6px" }}>
              {formatDayHeading(g.date, my.date)}
            </div>
            {g.items.map((t) => {
              const w = walletOf(t.wallet, wallets);
              const c = catOf(t.category);
              return (
                <button key={t.id} className="tx" onClick={() => onOpenTx(t)}>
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
                      <span className="small">{t.tx_time}</span>
                    </div>
                  </div>
                  <div className="tx-amt num">−{rm(t.amount_sen).replace("RM ", "RM\u00a0")}</div>
                </button>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
}
