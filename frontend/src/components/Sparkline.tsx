/* Response-time sparkline (Overview redesign) — a tiny SVG line drawn
 * from REAL check rows (Batch 2 checks table, newest first from the
 * API, reversed here to chronological order). Only checks that
 * actually measured a response are plotted; down checks carry no
 * response_ms and are skipped, never invented. Fewer than 2 measured
 * points = the honest "Not enough history yet" state, never a fake
 * line. Flat solid fill at low opacity — no gradients anywhere. */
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

const W = 120;
const H = 36;
const PAD = 2;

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
  const span = max - min || 1;
  const stepX = (W - PAD * 2) / (values.length - 1);
  const points = values.map((v, i) => {
    const x = PAD + i * stepX;
    const y = H - PAD - ((v - min) / span) * (H - PAD * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const color = TONE_COLOR[tone];
  const area = `0,${H} ${points.join(" ")} ${W},${H}`;
  return (
    <div>
      <p className="mb-1 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
        Response — last {values.length} checks
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-9 w-full"
        role="img"
        aria-label={`Response history from ${values[0]} ms to ${values[values.length - 1]} ms`}
        preserveAspectRatio="none"
      >
        <polygon
          points={area}
          style={{ fill: color }}
          fillOpacity={0.1}
        />
        <polyline
          points={points.join(" ")}
          fill="none"
          style={{ stroke: color }}
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
