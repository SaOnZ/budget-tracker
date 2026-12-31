import { useState } from "react";
import { api, ApiError } from "../api.ts";
import {
  ACCOUNT_GROUP_LABELS,
  CATEGORIES,
  GOAL_KINDS,
  GOAL_KIND_LABELS,
  GOAL_PRESETS,
  WALLET_COLORS,
  WALLET_KIND_LABELS,
  parseRmToSen,
  rm,
  walletOf,
  type AccountGroup,
  type CategoryId,
  type GoalKind,
  type RecurringBill,
  type SavingsGoal,
  type WalletDef,
  type WalletKind,
} from "../core.ts";
import { AnimatedRm, BottomSheet } from "../motion.tsx";

const BILL_PRESETS: Array<{ name: string; amount: string; category: CategoryId; dueDay: number }> = [
  { name: "CelcomDigi", amount: "98", category: "bills", dueDay: 20 },
  { name: "Unifi", amount: "129", category: "bills", dueDay: 15 },
  { name: "Netflix", amount: "55", category: "entertainment", dueDay: 17 },
  { name: "Spotify", amount: "16", category: "entertainment", dueDay: 10 },
  { name: "iCloud+", amount: "12.90", category: "entertainment", dueDay: 1 },
  { name: "Rent", amount: "800", category: "bills", dueDay: 1 },
  { name: "PTPTN", amount: "150", category: "bills", dueDay: 25 },
];

const WALLET_PRESETS: Array<{ name: string; short: string; kind: WalletKind; color: string; account_group: AccountGroup }> = [
  { name: "MAE Wallet", short: "MAE", kind: "ewallet", color: "#ca8a04", account_group: "spendable" },
  { name: "CIMB Bank", short: "CIMB", kind: "bank", color: "#be123c", account_group: "spendable" },
  { name: "GXBank", short: "GXBank", kind: "bank", color: "#7c3aed", account_group: "spendable" },
  { name: "Public Bank", short: "PBB", kind: "bank", color: "#ea580c", account_group: "spendable" },
  { name: "GrabPay", short: "GrabPay", kind: "ewallet", color: "#16a34a", account_group: "spendable" },
  { name: "ASB Account", short: "ASB", kind: "bank", color: "#2563eb", account_group: "wealth" },
  { name: "Tabung Haji", short: "TH", kind: "bank", color: "#059669", account_group: "wealth" },
];

export function Savings({
  month,
  wallets,
  goals,
  recurringBills,
  spendableSen,
  savingsWealthSen,
  netWorthSen,
  onTopUpGoal,
  onTransfer,
  onPayBill,
  onRefresh,
  onOpenSetup,
  onToast,
}: {
  month: string;
  wallets: WalletDef[];
  goals: SavingsGoal[];
  recurringBills: RecurringBill[];
  spendableSen: number;
  savingsWealthSen: number;
  netWorthSen: number;
  onTopUpGoal: (goalId: string) => void;
  onTransfer: () => void;
  onPayBill: (id: string) => Promise<void>;
  onRefresh: () => void;
  onOpenSetup: () => void;
  onToast: (msg: string) => void;
}) {
  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [gName, setGName] = useState("");
  const [gIcon, setGIcon] = useState("🎯");
  const [gColor, setGColor] = useState("#14b8a6");
  const [gKind, setGKind] = useState<GoalKind>("tabung");
  const [gTarget, setGTarget] = useState("");
  const [gOpening, setGOpening] = useState("");
  const [gMonthly, setGMonthly] = useState("");
  const [gDiv, setGDiv] = useState("");
  const [gBusy, setGBusy] = useState(false);

  const [reconcileTarget, setReconcileTarget] = useState<WalletDef | null>(null);
  const [reconcileVal, setReconcileVal] = useState("");
  const [rBusy, setRBusy] = useState(false);

  const [addWalletOpen, setAddWalletOpen] = useState(false);
  const [wName, setWName] = useState("");
  const [wShort, setWShort] = useState("");
  const [wKind, setWKind] = useState<WalletKind>("bank");
  const [wGroup, setWGroup] = useState<AccountGroup>("spendable");
  const [wColor, setWColor] = useState<string>(WALLET_COLORS[4]);
  const [wOpening, setWOpening] = useState("");
  const [wBusy, setWBusy] = useState(false);

  const [billName, setBillName] = useState("");
  const [billAmt, setBillAmt] = useState("");
  const [billWallet, setBillWallet] = useState(wallets[0]?.id ?? "rhb");
  const [billCat, setBillCat] = useState<CategoryId>("bills");
  const [billDay, setBillDay] = useState("1");

  const liqTotal = Math.max(0, spendableSen);
  const wealthTotal = Math.max(0, savingsWealthSen);
  const combinedPos = liqTotal + wealthTotal;
  const liqPct = combinedPos > 0 ? Math.round((liqTotal / combinedPos) * 100) : 50;

  function openCreateGoal() {
    setEditingGoal(null);
    setGName("");
    setGIcon("🎯");
    setGColor("#14b8a6");
    setGKind("tabung");
    setGTarget("");
    setGOpening("");
    setGMonthly("");
    setGDiv("");
    setGoalSheetOpen(true);
  }

  function openEditGoal(g: SavingsGoal) {
    setEditingGoal(g);
    setGName(g.name);
    setGIcon(g.icon);
    setGColor(g.color);
    setGKind(g.kind);
    setGTarget((g.target_sen / 100).toFixed(0));
    setGOpening((g.opening_sen / 100).toFixed(2));
    setGMonthly(g.monthly_plan_sen > 0 ? (g.monthly_plan_sen / 100).toFixed(0) : "");
    setGDiv(g.dividend_rate !== null ? String(g.dividend_rate) : "");
    setGoalSheetOpen(true);
  }

  async function saveGoal() {
    const target_sen = parseRmToSen(gTarget);
    if (!gName.trim() || target_sen <= 0) {
      onToast("Enter goal name and target RM");
      return;
    }
    const payload = {
      name: gName.trim(),
      icon: gIcon.trim() || "🎯",
      color: gColor,
      kind: gKind,
      target_sen,
      opening_sen: gOpening.trim() ? parseRmToSen(gOpening) : 0,
      monthly_plan_sen: gMonthly.trim() ? parseRmToSen(gMonthly) : 0,
      dividend_rate: gDiv.trim() ? Number(gDiv) : null,
    };
    setGBusy(true);
    try {
      if (editingGoal) {
        await api.updateGoal(editingGoal.id, payload);
        onToast("Goal updated!");
      } else {
        await api.createGoal(payload);
        onToast(`Created ${payload.name}!`);
      }
      setGoalSheetOpen(false);
      onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : "Could not save goal");
    } finally {
      setGBusy(false);
    }
  }

  async function removeGoal() {
    if (!editingGoal) return;
    setGBusy(true);
    try {
      await api.deleteGoal(editingGoal.id);
      setGoalSheetOpen(false);
      onToast("Goal removed");
      onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : "Could not remove goal");
    } finally {
      setGBusy(false);
    }
  }

  async function commitReconcile() {
    if (!reconcileTarget) return;
    const rawNum = Number(reconcileVal.trim());
    if (!Number.isFinite(rawNum)) {
      onToast("Enter a valid balance");
      return;
    }
    setRBusy(true);
    try {
      await api.reconcileWallet(reconcileTarget.id, Math.round(rawNum * 100));
      onToast(`${reconcileTarget.short} synced to ${rm(Math.round(rawNum * 100))}`);
      setReconcileTarget(null);
      onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : "Could not reconcile wallet");
    } finally {
      setRBusy(false);
    }
  }

  async function commitNewWallet() {
    if (!wName.trim()) {
      onToast("Enter wallet name");
      return;
    }
    setWBusy(true);
    try {
      const openingNum = Number(wOpening || 0);
      await api.createWallet({
        name: wName.trim(),
        short: wShort.trim() || wName.trim().split(/\s+/)[0].slice(0, 12),
        kind: wKind,
        color: wColor,
        primary: true,
        account_group: wGroup,
        opening_balance_sen: Number.isFinite(openingNum) ? Math.round(openingNum * 100) : 0,
      });
      setAddWalletOpen(false);
      setWName("");
      setWShort("");
      setWOpening("");
      onToast(`Added ${wName.trim()}`);
      onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : "Could not add wallet");
    } finally {
      setWBusy(false);
    }
  }

  return (
    <div>
      <div className="header" style={{ marginBottom: 8 }}>
        <div>
          <div className="small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Net Worth &amp; Tabung
          </div>
          <h1>Savings</h1>
        </div>
        <div className="row-start" style={{ gap: 6 }}>
          <button className="btn alt sm" onClick={openCreateGoal}>
            + Goal
          </button>
          <button className="icon-btn" aria-label="Setup & Security" onClick={onOpenSetup}>
            ⚙️
          </button>
        </div>
      </div>

      <div className="hero nw-hero">
        <div className="small" style={{ color: "rgba(255,255,255,0.75)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }}>
          Total Net Worth
        </div>
        <div className="hero-flow-amt num">
          <AnimatedRm sen={netWorthSen} />
        </div>
        <div className="split-bar">
          <i style={{ width: `${liqPct}%`, background: "#2dd4bf" }} />
          <i style={{ width: `${100 - liqPct}%`, background: "#fbbf24" }} />
        </div>
        <div className="row small" style={{ color: "rgba(255,255,255,0.88)" }}>
          <span>
            💧 Spendable: <b className="num">{rm(spendableSen)}</b>
          </span>
          <span>
            🔒 Savings: <b className="num">{rm(savingsWealthSen)}</b>
          </span>
        </div>
      </div>

      <div className="row" style={{ margin: "12px 2px 6px" }}>
        <h2 style={{ margin: 0 }}>Tabung &amp; Wealth Goals</h2>
        <span className="small">ASB / TH / Emergency</span>
      </div>

      {goals.length === 0 ? (
        <div className="card empty-card">
          <div className="emoji">🎯</div>
          <b>No savings goals yet</b>
          <p className="small" style={{ margin: "4px 0 10px" }}>
            Track your Emergency Fund, ASB, Tabung Haji, Fixed Deposit, or travel Tabung.
          </p>
          <button className="btn sm" style={{ margin: "0 auto" }} onClick={openCreateGoal}>
            + Create First Goal
          </button>
        </div>
      ) : (
        <div className="goal-grid">
          {goals.map((g) => {
            const pct = Math.min(100, Math.round((g.current_sen / Math.max(1, g.target_sen)) * 100));
            const r = 17;
            const circ = 2 * Math.PI * r;
            const dash = circ * (pct / 100);
            const rem = Math.max(0, g.target_sen - g.current_sen);
            const monthsEta = g.monthly_plan_sen > 0 && rem > 0 ? Math.ceil(rem / g.monthly_plan_sen) : null;
            const badge =
              g.dividend_rate !== null
                ? `~${g.dividend_rate}%/yr`
                : GOAL_KIND_LABELS[g.kind] ?? "Tabung";
            return (
              <div key={g.id} className="goal-card">
                <div className="goal-top">
                  <div className="goal-ring" onClick={() => openEditGoal(g)} title="Edit goal">
                    <svg viewBox="0 0 42 42">
                      <circle cx="21" cy="21" r={r} fill="none" stroke="var(--line)" strokeWidth="4" />
                      <circle
                        cx="21"
                        cy="21"
                        r={r}
                        fill="none"
                        stroke={g.color}
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={`${dash} ${circ}`}
                      />
                    </svg>
                    <span>{g.icon}</span>
                  </div>
                  <span className="goal-badge">{badge}</span>
                </div>
                <div className="goal-name" onClick={() => openEditGoal(g)} style={{ cursor: "pointer" }}>
                  {g.name}
                </div>
                <div className="goal-amt num">{rm(g.current_sen).replace(".00", "")}</div>
                <div className="small num">
                  {pct}% of {rm(g.target_sen).replace(".00", "")}
                  {monthsEta ? ` • ~${monthsEta}m` : ""}
                </div>
                <button
                  className="btn alt sm"
                  style={{ width: "100%", marginTop: 4 }}
                  onClick={() => onTopUpGoal(g.id)}
                >
                  + Top Up
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="row" style={{ margin: "16px 2px 6px" }}>
        <h2 style={{ margin: 0 }}>Wallets &amp; Balances</h2>
        <div className="row-start" style={{ gap: 10 }}>
          <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={onTransfer}>
            ⇄ Transfer
          </button>
          <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={() => setAddWalletOpen(true)}>
            + Add
          </button>
        </div>
      </div>
      <div className="card tight">
        {wallets.map((w) => (
          <div key={w.id} className="audit-row" style={{ alignItems: "center" }}>
            <div className="row-start" style={{ gap: 9 }}>
              <span className="wdot" style={{ background: w.color, width: 11, height: 11 }} />
              <div>
                <b style={{ fontSize: 13.5 }}>{w.name}</b>
                <div className="small">
                  {WALLET_KIND_LABELS[w.kind]} • {ACCOUNT_GROUP_LABELS[w.account_group ?? "spendable"]}
                </div>
              </div>
            </div>
            <div className="row-start" style={{ gap: 8 }}>
              <b className="num" style={{ fontSize: 13.5 }}>
                {rm(w.balance_sen ?? 0)}
              </b>
              <button
                className="btn alt sm"
                title="Reconcile real bank balance"
                onClick={() => {
                  setReconcileTarget(w);
                  setReconcileVal(((w.balance_sen ?? 0) / 100).toFixed(2));
                }}
              >
                ⚖️
              </button>
            </div>
          </div>
        ))}
      </div>

      <h2>Recurring Bills &amp; Subscriptions</h2>
      <div className="card tight">
        {recurringBills.map((b) => {
          const paid = b.last_paid_month === month;
          return (
            <div key={b.id} className="audit-row" style={{ alignItems: "center" }}>
              <div>
                <b>{b.name}</b> • <span className="num">{rm(b.amount_sen)}</span>
                <div className="small">
                  Day {b.due_day} • {walletOf(b.wallet, wallets).short} • {paid ? "Paid ✓" : "Unpaid"}
                </div>
              </div>
              <div className="row-start" style={{ gap: 6 }}>
                {paid ? (
                  <span className="tag inc">Paid ✓</span>
                ) : (
                  <button className="btn sm" onClick={() => void onPayBill(b.id)}>
                    Mark Paid
                  </button>
                )}
                <button
                  className="link"
                  style={{ fontSize: 13, padding: "2px 4px" }}
                  onClick={async () => {
                    await api.deleteRecurring(b.id);
                    onToast(`Removed ${b.name}`);
                    onRefresh();
                  }}
                >
                  ×
                </button>
              </div>
            </div>
          );
        })}

        <details style={{ marginTop: recurringBills.length ? 8 : 0 }}>
          <summary>
            <span>+ Add monthly bill</span>
            <span className="small">Presets</span>
          </summary>
          <div className="scroll-chips" style={{ marginTop: 6 }}>
            {BILL_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                className="chip"
                onClick={() => {
                  setBillName(p.name);
                  setBillAmt(p.amount);
                  setBillCat(p.category);
                  setBillDay(String(p.dueDay));
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
          <label htmlFor="s-bill-name">Bill Name</label>
          <input
            id="s-bill-name"
            value={billName}
            onChange={(e) => setBillName(e.target.value)}
            placeholder="e.g. Unifi, Rent"
          />
          <div className="grid2">
            <div>
              <label htmlFor="s-bill-amt">Amount (RM)</label>
              <input
                id="s-bill-amt"
                type="number"
                step="0.01"
                value={billAmt}
                onChange={(e) => setBillAmt(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="s-bill-day">Due Day (1–31)</label>
              <input
                id="s-bill-day"
                type="number"
                min="1"
                max="31"
                value={billDay}
                onChange={(e) => setBillDay(e.target.value)}
              />
            </div>
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="s-bill-w">Wallet</label>
              <select id="s-bill-w" value={billWallet} onChange={(e) => setBillWallet(e.target.value)}>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="s-bill-c">Category</label>
              <select
                id="s-bill-c"
                value={billCat}
                onChange={(e) => setBillCat(e.target.value as CategoryId)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            className="btn alt"
            disabled={!billName.trim() || parseRmToSen(billAmt) <= 0}
            onClick={async () => {
              try {
                await api.createRecurring({
                  name: billName.trim(),
                  amount_sen: parseRmToSen(billAmt),
                  wallet: billWallet,
                  category: billCat,
                  due_day: Math.min(31, Math.max(1, Number(billDay) || 1)),
                });
                setBillName("");
                setBillAmt("");
                onToast("Bill added!");
                onRefresh();
              } catch (err) {
                onToast(err instanceof ApiError ? err.message : "Could not add bill");
              }
            }}
          >
            + Save Bill
          </button>
        </details>
      </div>

      {/* Create / Edit Goal Sheet */}
      <BottomSheet
        open={goalSheetOpen}
        title={editingGoal ? "Edit Savings Goal" : "New Savings Goal"}
        onClose={() => setGoalSheetOpen(false)}
      >
        {!editingGoal && (
          <div className="scroll-chips" style={{ marginBottom: 8 }}>
            {GOAL_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                className="chip"
                onClick={() => {
                  setGName(p.name);
                  setGIcon(p.icon);
                  setGColor(p.color);
                  setGKind(p.kind);
                  setGTarget(p.targetRm);
                  setGMonthly(p.monthlyRm);
                  setGDiv(p.dividendRate !== undefined ? String(p.dividendRate) : "");
                }}
              >
                {p.icon} {p.name}
              </button>
            ))}
          </div>
        )}
        <div className="card">
          <label htmlFor="g-name" style={{ marginTop: 0 }}>
            Goal Name
          </label>
          <input id="g-name" value={gName} onChange={(e) => setGName(e.target.value)} placeholder="e.g. Emergency Fund, ASB" />
          <div className="grid2">
            <div>
              <label htmlFor="g-kind">Type</label>
              <select id="g-kind" value={gKind} onChange={(e) => setGKind(e.target.value as GoalKind)}>
                {GOAL_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {GOAL_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="g-icon">Emoji</label>
              <input id="g-icon" value={gIcon} onChange={(e) => setGIcon(e.target.value)} maxLength={4} />
            </div>
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="g-target">Target (RM)</label>
              <input id="g-target" type="number" step="100" value={gTarget} onChange={(e) => setGTarget(e.target.value)} />
            </div>
            <div>
              <label htmlFor="g-open">Starting Bal (RM)</label>
              <input id="g-open" type="number" step="0.01" value={gOpening} onChange={(e) => setGOpening(e.target.value)} placeholder="0.00" />
            </div>
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="g-mo">Monthly Plan (RM)</label>
              <input id="g-mo" type="number" step="50" value={gMonthly} onChange={(e) => setGMonthly(e.target.value)} placeholder="e.g. 500" />
            </div>
            <div>
              <label htmlFor="g-div">Est. Div % (optional)</label>
              <input id="g-div" type="number" step="0.1" value={gDiv} onChange={(e) => setGDiv(e.target.value)} placeholder="e.g. 5.5" />
            </div>
          </div>
        </div>
        <div className="sheet-sticky-foot">
          <button className="btn" disabled={gBusy} onClick={() => void saveGoal()}>
            {gBusy ? "Saving…" : editingGoal ? "Save Goal" : "Create Tabung"}
          </button>
          {editingGoal && (
            <button className="btn danger" style={{ marginTop: 8 }} disabled={gBusy} onClick={() => void removeGoal()}>
              Delete Goal
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Reconcile Wallet Balance Sheet */}
      <BottomSheet
        open={Boolean(reconcileTarget)}
        title={reconcileTarget ? `Reconcile ${reconcileTarget.short}` : "Reconcile"}
        onClose={() => setReconcileTarget(null)}
      >
        {reconcileTarget && (
          <>
            <p className="small" style={{ marginBottom: 10 }}>
              Tracked balance: <b className="num">{rm(reconcileTarget.balance_sen ?? 0)}</b>. Enter the real balance shown in your {reconcileTarget.name} app:
            </p>
            <div className="card">
              <div className="big-amt-wrap">
                <span className="big-amt-prefix">RM</span>
                <input
                  className="big-amt-input"
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  value={reconcileVal}
                  onChange={(e) => setReconcileVal(e.target.value)}
                />
              </div>
            </div>
            <div className="callout trf">
              Adjusts opening balance cleanly — does not distort monthly Cash Flow or spending!
            </div>
            <div className="sheet-sticky-foot">
              <button className="btn" disabled={rBusy} onClick={() => void commitReconcile()}>
                {rBusy ? "Syncing…" : "Update Real Balance"}
              </button>
            </div>
          </>
        )}
      </BottomSheet>

      {/* Add Wallet Sheet */}
      <BottomSheet open={addWalletOpen} title="Add Bank / e-Wallet" onClose={() => setAddWalletOpen(false)}>
        <div className="scroll-chips" style={{ marginBottom: 8 }}>
          {WALLET_PRESETS.filter((p) => !wallets.some((w) => w.name.toLowerCase() === p.name.toLowerCase())).map((p) => (
            <button
              key={p.name}
              type="button"
              className="chip"
              onClick={() => {
                setWName(p.name);
                setWShort(p.short);
                setWKind(p.kind);
                setWGroup(p.account_group);
                setWColor(p.color);
              }}
            >
              <span className="wdot" style={{ background: p.color }} />
              {p.short}
            </button>
          ))}
        </div>
        <div className="card">
          <label htmlFor="nw-name" style={{ marginTop: 0 }}>Name</label>
          <input id="nw-name" value={wName} onChange={(e) => setWName(e.target.value)} placeholder="e.g. MAE Wallet, GXBank" />
          <div className="grid2">
            <div>
              <label htmlFor="nw-short">Short</label>
              <input id="nw-short" value={wShort} onChange={(e) => setWShort(e.target.value)} placeholder="e.g. GXBank" />
            </div>
            <div>
              <label htmlFor="nw-bal">Opening Bal (RM)</label>
              <input id="nw-bal" type="number" step="0.01" value={wOpening} onChange={(e) => setWOpening(e.target.value)} placeholder="0.00" />
            </div>
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="nw-kind">Kind</label>
              <select id="nw-kind" value={wKind} onChange={(e) => setWKind(e.target.value as WalletKind)}>
                <option value="bank">Bank</option>
                <option value="ewallet">e-Wallet</option>
                <option value="card">Card</option>
              </select>
            </div>
            <div>
              <label htmlFor="nw-grp">Group</label>
              <select id="nw-grp" value={wGroup} onChange={(e) => setWGroup(e.target.value as AccountGroup)}>
                <option value="spendable">Spendable</option>
                <option value="savings">Savings</option>
                <option value="wealth">Wealth (ASB/TH/FD)</option>
              </select>
            </div>
          </div>
          <label>Color</label>
          <div className="row-start" style={{ gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            {WALLET_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setWColor(hex)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: "50%",
                  background: hex,
                  border: wColor === hex ? "3px solid var(--ink)" : "2px solid transparent",
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
        </div>
        <div className="sheet-sticky-foot">
          <button className="btn" disabled={wBusy || !wName.trim()} onClick={() => void commitNewWallet()}>
            {wBusy ? "Adding…" : "+ Add Account"}
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
