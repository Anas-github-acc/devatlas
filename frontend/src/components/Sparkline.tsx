/* Response-time sparkline — hand-rolled SVG (Batch 8).
 *
 * Batch 8 replaced the Recharts version with ~50 lines of SVG so
 * the Overview no longer downloads the 483 kB Recharts chunk for
 * ten tiny sparklines (Recharts now loads only on the detail page
 * and Analytics tab). The rules are unchanged from round 6: real
 * check rows only (newest first from the API, reversed here),
 * down checks carry no response_ms and are skipped, fewer than 2
 * measured points = the honest "Not enough history yet" state,
 * flat 10% fill, line colour = the project's CURRENT status, no
 * animation (ten sparklines animating on mount is motion noise).
 */
import { useState } from "react";
import type { CheckRow } from "../lib/client.ts";
import { formatResponseMs } from "../lib/status.ts";

export type SparkTone = "live" | "warning" | "down" | "muted";

const TONE_COLOR: Record<SparkTone, string> = {
  live: "var(--color-ok)",
  warning: "var(--color-warn)",
  down: "var(--color-down)",
  muted: "var(--color-idle)",
};

const W = 100;
const H = 36;
const PAD = 2;

export default function Sparkline({
  checks,
  tone,
}: {
  checks: CheckRow[];
  tone: SparkTone;
}) {
  const [hover, setHover] = useState<number | null>(null);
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
  const span = Math.max(1, max - min);
  const color = TONE_COLOR[tone];
  const x = (i: number) => PAD + (i / (values.length - 1)) * (W - PAD * 2);
  const y = (v: number) => H - PAD - ((v - min) / span) * (H - PAD * 2);
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const area = `${PAD},${H} ${line} ${W - PAD},${H}`;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    const idx = Math.round(ratio * (values.length - 1));
    setHover(Math.min(values.length - 1, Math.max(0, idx)));
  };

  return (
    <div>
      <p className="mb-1 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
        Response — last {values.length} checks
      </p>
      <div className="relative h-9 w-full">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-full w-full"
          role="img"
          aria-label={`Response history from ${values[0]} ms to ${values[values.length - 1]} ms`}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          <polygon points={area} fill={color} fillOpacity={0.1} />
          <polyline
            points={line}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {hover !== null ? (
            <circle
              cx={x(hover)}
              cy={y(values[hover])}
              r={2.2}
              fill={color}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>
        {hover !== null ? (
          <span
            className="pointer-events-none absolute -top-1 rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-lg"
            style={{
              left: `${(hover / (values.length - 1)) * 100}%`,
              transform: "translate(-50%, -100%)",
            }}
          >
            {formatResponseMs(values[hover])}
          </span>
        ) : null}
      </div>
    </div>
  );
}
