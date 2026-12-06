/* Status mix — horizontal stacked bar (redesign round 4).
 * Replaces the round-2 donut (research §4: angle/area are judged
 * poorly — a 24% vs 28% slice is indistinguishable; a stacked bar
 * reads length, the most accurately judged channel, and the same
 * legend keeps the exact counts). The segments are the REAL overview
 * summary counts — Live / Slow / Down / Unverified / No live URL /
 * Local only — nothing invented. Zero total = the honest empty
 * state, never a fake 100%. Round 5: segment colours are the audit
 * tokens (CSS variables), and the two unmonitored states join the
 * legend so the header numbers stay truthful. */
import type { OverviewSummary } from "../lib/client.ts";

const SLICES = [
  { key: "live", label: "Live", color: "var(--color-ok)" },
  { key: "warning", label: "Slow / cold start", color: "var(--color-warn)" },
  { key: "down", label: "Down", color: "var(--color-down)" },
  { key: "unverified", label: "Unverified", color: "var(--color-idle)" },
  { key: "no_live_url", label: "No live URL", color: "var(--color-idle)" },
  { key: "local_only", label: "Local only", color: "var(--color-faint)" },
  // Batch 7: agent-monitored but the laptop is off — grey, its own
  // segment so the mix never implies these are down.
  { key: "laptop_off", label: "Laptop off", color: "var(--color-idle)" },
] as const;

type SliceKey = (typeof SLICES)[number]["key"];

export default function StatusMixBar({
  summary,
}: {
  summary: OverviewSummary;
}) {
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
    no_live_url: summary.no_live_url,
    local_only: summary.local_only,
    laptop_off: summary.laptop_off,
  };

  return (
    <div>
      <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Status mix
      </h3>
      <p className="mt-0.5 text-xs text-muted">
        Share of projects by live status — real counts
      </p>
      {/* The bar itself: length is the honest channel. A faint track
          behind it so a 0% segment still reads as a scale. */}
      <div
        className="mt-4 flex h-3 overflow-hidden rounded-full bg-white/[0.04]"
        role="img"
        aria-label={`${summary.live} live, ${summary.warning} slow, ${summary.down} down, ${summary.unverified} unverified, ${summary.no_live_url} without a live URL, ${summary.local_only} local-only, ${summary.laptop_off} laptop off of ${total} projects`}
      >
        {SLICES.map((s) => {
          const count = counts[s.key];
          if (count <= 0) return null;
          return (
            <span
              key={s.key}
              style={{
                width: `${(count / total) * 100}%`,
                backgroundColor: s.color,
              }}
            />
          );
        })}
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        <span className="text-[28px] font-semibold leading-none text-ink">
          {total}
        </span>{" "}
        projects
      </p>
      <ul className="mt-4 space-y-2">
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
  );
}
