import { rm } from "./core.ts";

export interface DayPoint {
  iso: string;
  label: string;
  nice: string;
  sen: number;
}

export function BudgetRing({
  spentSen,
  budgetSen,
}: {
  spentSen: number;
  budgetSen: number;
}) {
  const pct = budgetSen > 0 ? Math.round((spentSen / budgetSen) * 100) : 0;
  const ratio = Math.min(1, spentSen / Math.max(1, budgetSen));
  const dashOffset = 465 * (1 - ratio);

  return (
    <div className="ring">
      <svg viewBox="0 0 176 176" aria-hidden="true">
        <circle cx="88" cy="88" r="74" stroke="rgba(255,255,255,.22)" />
        <circle
          className="v"
          cx="88"
          cy="88"
          r="74"
          style={{ strokeDashoffset: dashOffset }}
        />
      </svg>
      <div className="ring-in">
        <small>Total Spent</small>
        <b className="num">{rm(spentSen)}</b>
        <span className="num">
          {pct}% of {rm(budgetSen).replace(".00", "")}
        </span>
      </div>
    </div>
  );
}

export function DailyBarChart({
  points,
  selectedIso,
  onSelect,
}: {
  points: DayPoint[];
  selectedIso: string | null;
  onSelect: (iso: string) => void;
}) {
  const max = Math.max(10000, ...points.map((p) => p.sen));
  const W = 326;
  const H = 132;
  const padB = 22;
  const padT = 8;
  const bw = Math.max(6, W / points.length - 4);
  const selected = points.find((p) => p.iso === selectedIso);

  return (
    <div>
      <div className="tip num">
        {selected ? `${selected.nice}: ${rm(selected.sen)}` : "Tap a bar to see that day's total"}
      </div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily spending bar chart">
        {points.map((p, i) => {
          const h = Math.max(p.sen ? 6 : 2, (p.sen / max) * (H - padB - padT));
          const x = i * (W / points.length) + 2;
          const y = H - padB - h;
          const fill = p.iso === selectedIso ? "#0284c7" : p.sen ? "var(--acc)" : "var(--line)";
          return (
            <g
              key={p.iso}
              style={{ cursor: "pointer" }}
              onClick={() => onSelect(p.iso)}
            >
              <rect x={x} y={y} width={bw} height={h} rx="4" fill={fill} />
              <text x={x + bw / 2} y={H - 6} textAnchor="middle">
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
