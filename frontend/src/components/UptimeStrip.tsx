/* 90-day uptime strip (redesign round 4) — the status-page pattern
 * DevAtlas lacked (research §4): one coloured block per day, green /
 * amber / red, grey for days with no checks at all. Real check rows
 * only — a short history shows an honest partial strip, never fake
 * days. "Up" counts up + slow + cold-start (the service answered);
 * "down" is failed checks. Round 5: colours are the audit tokens. */
import type { UptimeDay } from "../lib/client.ts";

const COLORS: Record<UptimeDay["status"], string> = {
  up: "var(--color-ok)",
  partial: "var(--color-warn)",
  down: "var(--color-down)",
  none: "rgba(255,255,255,0.10)",
};

function dayTitle(d: UptimeDay): string {
  if (d.status === "none") return `${d.date} · no checks`;
  if (d.status === "up") return `${d.date} · all ${d.checks} checks up`;
  if (d.status === "down") return `${d.date} · all ${d.checks} checks down`;
  return `${d.date} · ${d.up} up, ${d.down} down of ${d.checks} checks`;
}

export default function UptimeStrip({ days }: { days: UptimeDay[] }) {
  if (days.length === 0) {
    return <p className="text-xs text-muted">No uptime history yet</p>;
  }
  const withData = days.filter((d) => d.status !== "none");
  const up = withData.reduce((n, d) => n + d.up, 0);
  const down = withData.reduce((n, d) => n + d.down, 0);
  const pct = up + down > 0 ? ((100 * up) / (up + down)).toFixed(1) : null;

  return (
    <div>
      <div
        className="flex gap-[2px]"
        role="img"
        aria-label={
          pct !== null
            ? `${pct}% uptime over the last ${days.length} days (${withData.length} days with checks)`
            : `No checks in the last ${days.length} days`
        }
      >
        {days.map((d) => (
          <span
            key={d.date}
            title={dayTitle(d)}
            className="h-2 min-w-0 flex-1 rounded-[2px]"
            style={{ backgroundColor: COLORS[d.status] }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
          Uptime {days.length}d
        </p>
        <p className="font-mono text-[13px] font-medium text-ink">
          {pct !== null ? `${pct}%` : "—"}
        </p>
      </div>
      <p className="mt-0.5 text-[11px] text-faint">
        <span className="text-emerald-400">■</span> up ·{" "}
        <span className="text-amber-400">■</span> partial ·{" "}
        <span className="text-red-400">■</span> down ·{" "}
        <span className="text-slate-500">■</span> no checks
      </p>
    </div>
  );
}
