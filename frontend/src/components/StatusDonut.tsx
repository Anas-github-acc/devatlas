/* Status donut (redesign round 2) — hand-rolled SVG, no chart
 * library (keeps the bundle small; Rung's hero lesson). The slices
 * are the REAL overview summary counts — Live / Slow / Down /
 * Unverified — nothing invented. Zero total = the honest empty
 * state, never a fake 100%. */
import type { OverviewSummary } from "../lib/client.ts";

const SLICES = [
  { key: "live", label: "Live", color: "#34d399" },
  { key: "warning", label: "Slow / cold start", color: "#fbbf24" },
  { key: "down", label: "Down", color: "#f87171" },
  { key: "unverified", label: "Unverified", color: "#94a3b8" },
] as const;

type SliceKey = (typeof SLICES)[number]["key"];

const R = 70;
const CIRC = 2 * Math.PI * R;

export default function StatusDonut({ summary }: { summary: OverviewSummary }) {
  const total = summary.total;
  if (total <= 0) {
    return (
      <div>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          Status mix
        </h3>
        <p className="mt-0.5 text-xs text-muted">
          Share of projects by live status
        </p>
        <p className="mt-4 text-sm text-muted">No projects yet</p>
      </div>
    );
  }

  const counts: Record<SliceKey, number> = {
    live: summary.live,
    warning: summary.warning,
    down: summary.down,
    unverified: summary.unverified,
  };

  let offset = 0;
  const segments = SLICES.map((s) => {
    const frac = counts[s.key] / total;
    const seg = { ...s, frac, dashOffset: offset };
    offset += frac * CIRC;
    return seg;
  }).filter((s) => s.frac > 0);

  return (
    <div>
      <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Status mix
      </h3>
      <p className="mt-0.5 text-xs text-muted">
        Share of projects by live status — real counts
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-6">
        <svg
          viewBox="0 0 180 180"
          className="h-44 w-44 shrink-0"
          role="img"
          aria-label={`${summary.live} live, ${summary.warning} slow, ${summary.down} down, ${summary.unverified} unverified of ${total} projects`}
        >
          <circle
            cx="90"
            cy="90"
            r={R}
            fill="none"
            stroke="#1b2a44"
            strokeWidth={22}
          />
          {segments.map((s) => (
            <circle
              key={s.key}
              cx="90"
              cy="90"
              r={R}
              fill="none"
              stroke={s.color}
              strokeWidth={22}
              strokeDasharray={`${s.frac * CIRC} ${CIRC}`}
              strokeDashoffset={-s.dashOffset}
              transform="rotate(-90 90 90)"
            />
          ))}
          <text
            x="90"
            y="88"
            textAnchor="middle"
            className="fill-white font-mono text-[28px] font-semibold"
          >
            {total}
          </text>
          <text x="90" y="106" textAnchor="middle" className="fill-slate-400 text-xs">
            projects
          </text>
        </svg>
        <ul className="min-w-40 flex-1 space-y-2">
          {SLICES.map((s) => {
            const count = counts[s.key];
            const pct = Math.round((count / total) * 100);
            return (
              <li key={s.key} className="flex items-center gap-2 text-sm">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: s.color }}
                />
                <span className="text-ink">{s.label}</span>
                <span className="ml-auto font-mono text-[13px] font-medium text-ink">
                  {count}
                </span>
                <span className="w-10 text-right font-mono text-xs text-muted">
                  {pct}%
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
