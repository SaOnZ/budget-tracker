import { useRef, type PointerEvent } from "react";
import { rm } from "./core.ts";
import { AnimatedRm } from "./motion.tsx";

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
        <b className="num">
          <AnimatedRm sen={spentSen} />
        </b>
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
  const svgRef = useRef<SVGSVGElement | null>(null);
  const scrubbingRef = useRef(false);

  const max = Math.max(10000, ...points.map((p) => p.sen));
  const W = 326;
  const H = 148;
  const padB = 22;
  const padT = 22;
  const bw = Math.max(6, W / points.length - 4);
  const selected = points.find((p) => p.iso === selectedIso);

  function pickAtClientX(clientX: number) {
    const svg = svgRef.current;
    if (!svg || !points.length) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    const idx = Math.floor(ratio * points.length);
    const p = points[idx];
    if (p && p.iso !== selectedIso) onSelect(p.iso);
  }

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    scrubbingRef.current = true;
    pickAtClientX(e.clientX);
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (!scrubbingRef.current) return;
    pickAtClientX(e.clientX);
  }

  function onPointerUp() {
    scrubbingRef.current = false;
  }

  return (
    <div>
      <div className="tip num">
        {selected ? `${selected.nice}: ${rm(selected.sen)}` : "Tap or drag across bars"}
      </div>
      <svg
        ref={svgRef}
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Daily spending bar chart"
        style={{ touchAction: "pan-y", cursor: "pointer" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        {points.map((p, i) => {
          const h = Math.max(p.sen ? 7 : 3, (p.sen / max) * (H - padB - padT));
          const x = i * (W / points.length) + 2;
          const y = H - padB - h;
          const active = p.iso === selectedIso;
          const fill = active ? "#0284c7" : p.sen ? "var(--acc)" : "var(--line)";
          return (
            <g key={p.iso}>
              <rect
                className="chart-bar"
                x={x}
                y={y}
                width={bw}
                height={h}
                rx="4"
                fill={fill}
              />
              {active && p.sen > 0 && (
                <text
                  x={Math.max(20, Math.min(W - 20, x + bw / 2))}
                  y={Math.max(12, y - 5)}
                  textAnchor="middle"
                  style={{ fontSize: 10, fontWeight: 800, fill: "#0284c7" }}
                >
                  {(p.sen / 100).toFixed(0)}
                </text>
              )}
              <text
                x={x + bw / 2}
                y={H - 6}
                textAnchor="middle"
                style={{ fontWeight: active ? 800 : 500, fill: active ? "var(--ink)" : "var(--mute)" }}
              >
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
