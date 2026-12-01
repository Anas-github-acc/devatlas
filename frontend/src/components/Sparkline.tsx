/* Response-time sparkline (redesign round 6) — Recharts AreaChart now,
 * the same rules as the hand-rolled SVG it replaces: a tiny line drawn
 * from REAL check rows (Batch 2 checks table, newest first from the
 * API, reversed here to chronological order). Only checks that
 * actually measured a response are plotted; down checks carry no
 * response_ms and are skipped, never invented. Fewer than 2 measured
 * points = the honest "Not enough history yet" state, never a fake
 * line. Flat solid fill at low opacity — no gradients anywhere.
 * The line colour is the project's CURRENT status, never always-green
 * (round 5). Animation is off — ten sparklines animating on every
 * Overview mount would be motion noise, not information. */
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CheckRow } from "../lib/client.ts";

export type SparkTone = "live" | "warning" | "down" | "muted";

/* Round 5: tones come from the audit tokens (CSS variables, not
 * hardcoded hex), and the fill below the line is 10% — the line
 * colour is the project's CURRENT status, never always-green. */
const TONE_COLOR: Record<SparkTone, string> = {
  live: "var(--color-ok)",
  warning: "var(--color-warn)",
  down: "var(--color-down)",
  muted: "var(--color-idle)",
};

function SparkTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: { ms: number } }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded border border-line bg-raised px-2 py-1 font-mono text-[11px] text-ink shadow-lg">
      {payload[0].payload.ms} ms
    </div>
  );
}

export default function Sparkline({
  checks,
  tone,
}: {
  checks: CheckRow[];
  tone: SparkTone;
}) {
  const values = [...checks]
    .reverse()
    .map((c) => c.response_ms)
    .filter((ms): ms is number => ms !== null && ms !== undefined)
    .slice(-24);
  if (values.length < 2) {
    return <p className="text-xs text-muted">Not enough history yet</p>;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const color = TONE_COLOR[tone];
  const data = values.map((ms, i) => ({ i, ms }));
  return (
    <div>
      <p className="mb-1 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
        Response — last {values.length} checks
      </p>
      <div
        className="h-9 w-full"
        role="img"
        aria-label={`Response history from ${values[0]} ms to ${values[values.length - 1]} ms`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
            <XAxis dataKey="i" hide />
            <YAxis domain={[min - 1, max + 1]} hide />
            <Tooltip content={<SparkTooltip />} cursor={{ stroke: color, strokeOpacity: 0.3 }} />
            <Area
              type="monotone"
              dataKey="ms"
              stroke={color}
              strokeWidth={1.5}
              fill={color}
              fillOpacity={0.1}
              dot={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
