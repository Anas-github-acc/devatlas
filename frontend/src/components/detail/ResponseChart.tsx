/* Response-time graph (Batch 6) — the detail page's centrepiece.
 *
 * Data comes from GET /projects/{id}/checks?range= : raw points
 * for 24h, hourly buckets (avg + p95, up/slow/down counts) for
 * 7d/30d. The slow threshold is drawn, down periods are shaded,
 * and hours with no measurements stay gaps — the line never
 * invents a zero. Lazy-loaded from ProjectDetail so Recharts
 * stays out of the entry chunk.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ApiError,
  projectsApi,
  type CheckSeries,
  type SeriesBucket,
  type SeriesRange,
  type SeriesRawPoint,
} from "../../lib/client.ts";
import { formatResponseMs } from "../../lib/status.ts";
import { cx } from "../../utils/cx.ts";

const RANGES: { id: SeriesRange; label: string }[] = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
];

interface ChartPoint {
  t: number;
  value: number | null;
  /* Batch 8 segment coloring: the line is indigo at/below the
   * slow threshold and amber above it. Two series with bridge
   * points at crossings keep the line continuous without
   * inventing data. */
  okValue: number | null;
  slowValue: number | null;
  p95: number | null;
  checks: number;
  up: number;
  slow: number;
  down: number;
  result?: string;
}

function withSegments(points: ChartPoint[], threshold: number): ChartPoint[] {
  return points.map((p, i) => {
    if (p.value === null) return { ...p, okValue: null, slowValue: null };
    const slow = p.value > threshold;
    // Bridge: if a neighbour sits on the other side, this point
    // belongs to both series so the two lines meet here.
    const prev = points[i - 1];
    const next = points[i + 1];
    const crosses =
      (prev?.value != null && (prev.value > threshold) !== slow) ||
      (next?.value != null && (next.value > threshold) !== slow);
    return {
      ...p,
      okValue: !slow || crosses ? p.value : null,
      slowValue: slow || crosses ? p.value : null,
    };
  });
}

function toChartPoints(series: CheckSeries): ChartPoint[] {
  const base = { okValue: null, slowValue: null };
  if (!series.bucketed) {
    return (series.points as SeriesRawPoint[]).map((p) => ({
      ...base,
      t: new Date(p.t).getTime(),
      value: p.ms,
      p95: null,
      checks: 1,
      up: p.result === "up" || p.result === "cold-start" ? 1 : 0,
      slow: p.result === "slow" ? 1 : 0,
      down: p.result === "down" ? 1 : 0,
      result: p.result,
    }));
  }
  return (series.points as SeriesBucket[]).map((b) => ({
    ...base,
    t: new Date(b.t).getTime(),
    value: b.avg_ms,
    p95: b.p95_ms,
    checks: b.checks,
    up: b.up,
    slow: b.slow,
    down: b.down,
  }));
}

/* Contiguous down spans for shading. Raw: a span runs from the
 * first down point to the next point that answered. Bucketed:
 * consecutive buckets containing a down check. */
function downSpans(points: ChartPoint[], bucketed: boolean) {
  const spans: { x1: number; x2: number }[] = [];
  let start: number | null = null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const isDown = bucketed ? p.down > 0 : p.result === "down";
    if (isDown && start === null) start = p.t;
    if (!isDown && start !== null) {
      spans.push({ x1: start, x2: p.t });
      start = null;
    }
  }
  if (start !== null && points.length > 0) {
    const last = points[points.length - 1];
    spans.push({ x1: start, x2: bucketed ? last.t + 3_600_000 : last.t });
  }
  return spans;
}

function tickFormatter(range: SeriesRange) {
  const fmt =
    range === "24h"
      ? new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      : range === "7d"
        ? new Intl.DateTimeFormat("en-GB", {
            weekday: "short",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : new Intl.DateTimeFormat("en-GB", {
            day: "numeric",
            month: "short",
          });
  return (t: number) => fmt.format(new Date(t));
}

/* Cold-start wakes take 40-60 s; on a full-scale axis they crush
 * the normal 150-400 ms band into the baseline. Cap the axis at
 * 3x the slow threshold (or just above the p95 of plotted values
 * when that is higher) and let spikes clip at the top — the
 * tooltip always shows the exact measured value. */
function yCap(points: ChartPoint[], threshold: number): number {
  const values = points
    .map((p) => p.value)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  if (values.length === 0) return threshold * 3;
  const p95 = values[Math.max(0, Math.ceil(0.95 * values.length) - 1)];
  const dataMax = Math.max(
    ...points.map((p) => Math.max(p.value ?? 0, p.p95 ?? 0)),
  );
  return Math.min(dataMax, Math.max(threshold * 3, Math.ceil(p95 * 1.3)));
}

function fullTime(t: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(t));
}

const RESULT_CHIP: Record<string, string> = {
  up: "bg-emerald-950 text-emerald-300",
  slow: "bg-amber-950 text-amber-300",
  "cold-start": "bg-sky-950 text-sky-300",
  down: "bg-red-950 text-red-300",
};

function ChartTooltip({
  active,
  payload,
  bucketed,
  cap,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  bucketed: boolean;
  cap: number;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0].payload;
  const clippedHere = p.value !== null && p.value > cap;
  return (
    <div className="min-w-44 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 shadow-xl">
      <div className="flex items-center gap-2">
        <p className="text-caption-1-medium text-text-tertiary">
          {fullTime(p.t)}
          {bucketed ? " · 1 h bucket" : ""}
        </p>
        {p.result ? (
          <span
            className={cx(
              "rounded-full px-1.5 py-px text-[10px] font-medium",
              RESULT_CHIP[p.result] ?? "bg-panel-2 text-muted",
            )}
          >
            {p.result}
          </span>
        ) : null}
      </div>
      {p.value !== null ? (
        <p className="mt-1 font-mono text-base font-medium text-text-primary">
          {bucketed ? (
            <span className="text-caption-1-medium text-text-tertiary">
              avg{" "}
            </span>
          ) : null}
          {formatResponseMs(p.value)}
          {p.p95 !== null ? (
            <span className="text-body-regular text-text-secondary">
              {" "}
              · p95 {formatResponseMs(p.p95)}
            </span>
          ) : null}
        </p>
      ) : (
        <p className="mt-1 text-body-medium text-text-primary">
          No measured response
        </p>
      )}
      <p className="mt-1 flex flex-wrap items-center gap-x-2.5 text-caption-1-medium text-text-secondary">
        <span>
          {p.checks} check{p.checks === 1 ? "" : "s"}
        </span>
        {p.up > 0 ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {p.up} up
          </span>
        ) : null}
        {p.slow > 0 ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            {p.slow} slow
          </span>
        ) : null}
        {p.down > 0 ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
            {p.down} down
          </span>
        ) : null}
      </p>
      {clippedHere ? (
        <p className="mt-1 text-caption-1-medium text-text-tertiary">
          Above the {formatResponseMs(cap)} axis cap — exact value above.
        </p>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-caption-1-medium tracking-wide text-text-tertiary uppercase">
        {label}
      </span>
      <span className="font-mono text-body-medium text-text-primary">
        {value}
      </span>
    </div>
  );
}

export default function ResponseChart({
  projectId,
  refreshKey = 0,
}: {
  projectId: number;
  refreshKey?: number;
}) {
  const [range, setRange] = useState<SeriesRange>("24h");
  const [series, setSeries] = useState<CheckSeries | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSeries(await projectsApi.checksSeries(projectId, range));
      setError(null);
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : "Could not load response times",
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, range]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const points = useMemo(
    () => (series ? toChartPoints(series) : []),
    [series],
  );
  const spans = useMemo(
    () => (series ? downSpans(points, series.bucketed) : []),
    [points, series],
  );
  const stats = useMemo(() => {
    const measured = points.filter((p) => p.value !== null);
    const checks = points.reduce((n, p) => n + p.checks, 0);
    const down = points.reduce((n, p) => n + p.down, 0);
    if (measured.length === 0) return { checks, down, avg: null, peak: null };
    const weighted = measured.reduce(
      (n, p) => n + (p.value as number) * Math.max(1, p.checks),
      0,
    );
    const weight = measured.reduce((n, p) => n + Math.max(1, p.checks), 0);
    const peak = Math.max(
      ...measured.map((p) => p.p95 ?? (p.value as number)),
    );
    return {
      checks,
      down,
      avg: Math.round(weighted / weight),
      peak,
    };
  }, [points]);

  const threshold = series?.slow_threshold_ms ?? 2000;
  const chartPoints = useMemo(
    () => withSegments(points, threshold),
    [points, threshold],
  );
  const hasData = points.some((p) => p.checks > 0);
  const cap = yCap(points, threshold);
  const dataMax = Math.max(
    0,
    ...points.map((p) => Math.max(p.value ?? 0, p.p95 ?? 0)),
  );
  const clipped = dataMax > cap;
  /* Deliberate ticks: baseline, mid, the slow threshold (amber),
   * and the cap — four labels the eye can actually use. */
  const yTicks = useMemo(() => {
    const raw = [0, Math.round(threshold / 2), threshold, cap];
    return [...new Set(raw.filter((v) => v <= cap))].sort((a, b) => a - b);
  }, [threshold, cap]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div
          className="flex rounded-full bg-background-secondary-default p-1"
          role="group"
          aria-label="Response time range"
        >
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              aria-pressed={range === r.id}
              className={cx(
                "rounded-full px-3.5 py-1.5 text-body-medium transition-colors duration-150 ease focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none",
                range === r.id
                  ? "bg-accent-500 text-white"
                  : "text-text-secondary hover:text-text-primary",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
        <p className="text-caption-1-medium text-text-tertiary">
          <span className="text-[#828fff]">—</span> fast ·{" "}
          <span className="text-amber-400">—</span> over{" "}
          {formatResponseMs(threshold)}
          {spans.length > 0 ? (
            <>
              {" · "}
              <span className="text-red-400">▮</span> down periods shaded
            </>
          ) : null}
          {clipped ? (
            <>
              {" · "}spikes above {formatResponseMs(cap)} clipped — hover
              for exact values
            </>
          ) : null}
        </p>
        <div className="ml-auto flex items-start gap-6">
          <Stat
            label="Avg"
            value={stats.avg !== null ? formatResponseMs(stats.avg) : "—"}
          />
          <Stat
            label={series?.bucketed ? "Peak p95" : "Slowest"}
            value={stats.peak !== null ? formatResponseMs(stats.peak) : "—"}
          />
          <Stat label="Checks" value={String(stats.checks)} />
          <Stat label="Down" value={String(stats.down)} />
        </div>
      </div>

      {loading ? (
        <div
          className="flex h-[280px] items-end gap-1.5 rounded-2xl bg-background-secondary-default px-6 pt-10 pb-8"
          aria-label="Loading response times"
          role="status"
        >
          {[38, 52, 44, 63, 48, 70, 55, 42, 60, 47, 66, 50, 58, 45, 62, 52].map(
            (h, i) => (
              <span
                key={i}
                className="flex-1 animate-pulse rounded-t bg-white/[0.07]"
                style={{ height: `${h}%`, animationDelay: `${i * 70}ms` }}
              />
            ),
          )}
        </div>
      ) : error ? (
        <div className="flex h-[280px] flex-col items-center justify-center gap-3 rounded-2xl bg-background-tertiary-error px-4 text-center">
          <p className="text-body-medium text-text-primary">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-full bg-background-secondary-default px-4 py-1.5 text-body-medium text-text-primary transition-colors duration-150 ease hover:bg-background-secondary-hover"
          >
            Retry
          </button>
        </div>
      ) : !hasData ? (
        <div className="flex h-[280px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-background-secondary-default px-4 text-center">
          <p className="text-body-medium text-text-primary">
            No checks in this range
          </p>
          <p className="text-body-regular text-text-secondary">
            Response times appear here once the poller has probed this
            project in the selected window.
          </p>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <ComposedChart
            data={chartPoints}
            margin={{ top: 10, right: 14, bottom: 2, left: 2 }}
          >
            <defs>
              <linearGradient id="respFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#5e6ad2" stopOpacity={0.42} />
                <stop offset="55%" stopColor="#5e6ad2" stopOpacity={0.14} />
                <stop offset="100%" stopColor="#5e6ad2" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="respFillSlow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.30} />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid
              stroke="rgba(255,255,255,0.05)"
              vertical={false}
            />
            <XAxis
              dataKey="t"
              type="number"
              domain={["dataMin", "dataMax"]}
              tickFormatter={tickFormatter(range)}
              tick={{
                fill: "#7d8aa5",
                fontSize: 11,
                fontFamily: "ui-monospace, monospace",
              }}
              axisLine={{ stroke: "rgba(255,255,255,0.10)" }}
              tickLine={false}
              tickMargin={8}
              minTickGap={56}
            />
            <YAxis
              ticks={yTicks}
              tickFormatter={(v: number) => formatResponseMs(v)}
              tick={(props: {
                x?: string | number;
                y?: string | number;
                payload?: { value: number };
              }) => (
                <text
                  x={props.x}
                  y={props.y}
                  dy={4}
                  textAnchor="end"
                  fontSize={11}
                  fontFamily="ui-monospace, monospace"
                  fill={
                    props.payload?.value === threshold ? "#fbbf24" : "#7d8aa5"
                  }
                >
                  {formatResponseMs(props.payload?.value ?? 0)}
                </text>
              )}
              axisLine={false}
              tickLine={false}
              width={58}
              domain={[0, cap]}
              allowDataOverflow
            />
            <Tooltip
              content={
                <ChartTooltip bucketed={series?.bucketed ?? false} cap={cap} />
              }
              cursor={{
                stroke: "rgba(130,143,255,0.45)",
                strokeDasharray: "3 3",
              }}
            />
            {spans.map((s, i) => (
              <ReferenceArea
                key={i}
                x1={s.x1}
                x2={s.x2}
                fill="#f87171"
                fillOpacity={0.10}
                stroke="#f87171"
                strokeOpacity={0.25}
              />
            ))}
            <ReferenceLine
              y={threshold}
              stroke="#fbbf24"
              strokeDasharray="5 4"
              strokeOpacity={0.65}
              label={{
                value: `Slow > ${formatResponseMs(threshold)}`,
                position: "insideTopRight",
                fill: "#fbbf24",
                fontSize: 11,
                fontFamily: "ui-monospace, monospace",
              }}
            />
            <Area
              type="monotone"
              dataKey="okValue"
              stroke="#828fff"
              strokeWidth={2.25}
              fill="url(#respFill)"
              connectNulls={false}
              dot={false}
              activeDot={{
                r: 4,
                fill: "#828fff",
                stroke: "#0b1120",
                strokeWidth: 2,
              }}
              isAnimationActive
              animationDuration={650}
              animationEasing="ease-out"
            />
            <Area
              type="monotone"
              dataKey="slowValue"
              stroke="#fbbf24"
              strokeWidth={2.25}
              fill="url(#respFillSlow)"
              connectNulls={false}
              dot={false}
              activeDot={{
                r: 4,
                fill: "#fbbf24",
                stroke: "#0b1120",
                strokeWidth: 2,
              }}
              isAnimationActive
              animationDuration={650}
              animationEasing="ease-out"
            />
            {series?.bucketed ? (
              <Line
                type="monotone"
                dataKey="p95"
                stroke="#c7d2fe"
                strokeWidth={1.25}
                strokeDasharray="3 3"
                strokeOpacity={0.7}
                dot={false}
                connectNulls={false}
                isAnimationActive
                animationDuration={650}
                animationEasing="ease-out"
              />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
