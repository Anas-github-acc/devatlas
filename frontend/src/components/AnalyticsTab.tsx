/* Analytics tab (redesign round 6) — the "trends" half of the Overview.
 * Everything here is real poller data, never invented:
 * - Response-time trend: median response per hour (7d) or per day
 *   (30d/90d) for one project, from `GET /checks?since=` rows.
 * - Slowest projects: ranked by the latest measured response.
 * - Uptime history: the per-day strips for the selected period.
 * Where a project has too little history, the honest empty state
 * shows instead of a fake line. */
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ApiError,
  projectsApi,
  type CheckRow,
  type OverviewData,
  type UptimeDay,
} from "../lib/client.ts";
import {
  displayStatus,
  formatResponseMs,
} from "../lib/status.ts";
import UptimeStrip from "./UptimeStrip.tsx";
import { inputClass } from "./ui.tsx";

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

interface TrendPoint {
  label: string;
  median: number;
  checks: number;
}

/* Bucket real check rows into hourly (7d) or daily (30d/90d) medians.
 * Only rows that measured a response count; a bucket with no measured
 * rows is dropped, never drawn as zero. */
function bucketTrend(rows: CheckRow[], periodDays: number): TrendPoint[] {
  const hourly = periodDays <= 7;
  const buckets = new Map<string, { label: string; values: number[]; at: number }>();
  const fmtHour = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const fmtDay = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
  });
  for (const row of rows) {
    if (row.response_ms === null || row.response_ms === undefined) continue;
    if (!row.checked_at) continue;
    const at = new Date(row.checked_at).getTime();
    const d = new Date(at);
    const key = hourly
      ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`
      : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const label = hourly ? fmtHour.format(d) : fmtDay.format(d);
    const bucket = buckets.get(key) ?? { label, values: [], at };
    bucket.values.push(row.response_ms);
    if (at < bucket.at) bucket.at = at;
    buckets.set(key, bucket);
  }
  return [...buckets.values()]
    .sort((a, b) => a.at - b.at)
    .map((b) => ({ label: b.label, median: median(b.values), checks: b.values.length }));
}

function uptimePct(days: UptimeDay[] | undefined): string {
  if (!days) return "—";
  const withData = days.filter((d) => d.status !== "none");
  const up = withData.reduce((n, d) => n + d.up, 0);
  const down = withData.reduce((n, d) => n + d.down, 0);
  if (up + down === 0) return "—";
  return `${((100 * up) / (up + down)).toFixed(1)}%`;
}

function TrendTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: TrendPoint }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-md border border-line bg-raised px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-ink">{label}</p>
      <p className="mt-0.5 font-mono text-muted">
        median {formatResponseMs(point.median)} · {point.checks} check
        {point.checks === 1 ? "" : "s"}
      </p>
    </div>
  );
}

export default function AnalyticsTab({
  data,
  uptimeDays,
  periodDays,
}: {
  data: OverviewData;
  uptimeDays: Record<number, UptimeDay[]>;
  periodDays: number;
}) {
  /* Measured projects, slowest first — the picker defaults to the
   * slowest one, since that is the trend worth watching first. */
  const measured = useMemo(
    () =>
      data.projects
        .filter((ps) => ps.latest_check?.response_ms != null)
        .map((ps) => ({
          id: ps.project.id,
          name: ps.project.name,
          ms: ps.latest_check!.response_ms!,
        }))
        .sort((a, b) => b.ms - a.ms),
    [data],
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = measured.find((m) => m.id === selectedId) ?? measured[0] ?? null;

  const [trend, setTrend] = useState<TrendPoint[] | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) {
      setTrend(null);
      return;
    }
    let cancelled = false;
    setTrendLoading(true);
    setTrendError(null);
    const since = new Date(
      Date.now() - periodDays * 24 * 60 * 60 * 1000,
    ).toISOString();
    projectsApi
      .checks(selected.id, 1000, since)
      .then((rows) => {
        if (!cancelled) setTrend(bucketTrend(rows, periodDays));
      })
      .catch((err) => {
        if (!cancelled) {
          setTrendError(
            err instanceof ApiError ? err.message : "Could not load checks",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setTrendLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, periodDays]);

  const slowest = useMemo(
    () =>
      [...data.projects]
        .filter((ps) => ps.latest_check?.response_ms != null)
        .sort(
          (a, b) =>
            (b.latest_check!.response_ms ?? 0) -
            (a.latest_check!.response_ms ?? 0),
        )
        .slice(0, 5),
    [data],
  );

  const withHistory = useMemo(
    () =>
      [...data.projects]
        .filter((ps) => (uptimeDays[ps.project.id] ?? []).length > 0)
        .sort((a, b) => a.project.name.localeCompare(b.project.name)),
    [data, uptimeDays],
  );

  return (
    <div className="space-y-6">
      {/* Response-time trend — one project at a time, median per
          bucket, real rows only. */}
      <section className="glass rounded-xl p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
              Response-time trend
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Median response per {periodDays <= 7 ? "hour" : "day"} · last{" "}
              {periodDays} days · real checks only
            </p>
          </div>
          {measured.length > 0 ? (
            <label className="flex items-center gap-2 text-sm text-muted">
              Project
              <select
                className={`${inputClass} w-auto`}
                value={selected?.id ?? ""}
                onChange={(e) => setSelectedId(Number(e.target.value))}
                aria-label="Project for the trend chart"
              >
                {measured.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {formatResponseMs(m.ms)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {trendLoading ? (
          <div className="mt-4 h-[220px] animate-pulse rounded-lg bg-surface" />
        ) : trendError ? (
          <p className="mt-4 text-sm text-red-300">{trendError}</p>
        ) : !selected ? (
          <p className="mt-4 text-sm text-muted">
            No project has a measured response yet
          </p>
        ) : !trend || trend.length < 2 ? (
          <p className="mt-4 text-sm text-muted">
            Not enough checks for {selected.name} in the last {periodDays}{" "}
            days to draw a trend yet
          </p>
        ) : (
          <div className="mt-4 h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              {/* Round 7: right margin 24 (was 8) — with only two
                  buckets the last X tick ("1 Dec") sat on the chart's
                  right edge and its centered label clipped to "1 De". */}
              <AreaChart data={trend} margin={{ top: 4, right: 24, bottom: 0, left: 0 }}>
                <CartesianGrid
                  stroke="rgba(255,255,255,0.06)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  interval={Math.max(0, Math.floor(trend.length / 6))}
                />
                <YAxis
                  domain={[0, "dataMax"]}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) => formatResponseMs(v)}
                  width={64}
                />
                <Tooltip content={<TrendTooltip />} />
                <Area
                  type="monotone"
                  dataKey="median"
                  stroke="var(--color-accent)"
                  strokeWidth={2}
                  fill="var(--color-accent)"
                  fillOpacity={0.15}
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Slowest projects — ranked by the latest measured response. */}
        <section className="glass rounded-xl p-5">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            Slowest projects
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            By latest measured response · Slow &gt;{" "}
            {data.slow_threshold_ms >= 1000
              ? `${(data.slow_threshold_ms / 1000).toFixed(0)} s`
              : `${data.slow_threshold_ms} ms`}
          </p>
          {slowest.length === 0 ? (
            <p className="mt-4 text-sm text-muted">
              No measured responses yet
            </p>
          ) : (
            <ol className="mt-4 space-y-3">
              {slowest.map((ps, i) => {
                const meta = displayStatus(ps);
                return (
                  <li key={ps.project.id} className="flex items-center gap-3 text-sm">
                    <span className="w-4 font-mono text-xs text-muted">
                      {i + 1}.
                    </span>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-ink">
                      {ps.project.name}
                    </span>
                    <span className="font-mono text-[13px] text-muted">
                      {uptimePct(uptimeDays[ps.project.id])} · {periodDays}d
                    </span>
                    <span
                      className={`font-mono text-[13px] font-medium ${
                        meta.key === "warning" ? "text-amber-400" : "text-ink"
                      }`}
                    >
                      {formatResponseMs(ps.latest_check!.response_ms)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Uptime history for the period — one strip per project. */}
        <section className="glass rounded-xl p-5">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            Uptime history
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            Last {periodDays} days · real check rows, gaps stay grey
          </p>
          {withHistory.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No uptime history yet</p>
          ) : (
            <ul className="mt-4 space-y-4">
              {withHistory.map((ps) => (
                <li key={ps.project.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium text-ink">
                      {ps.project.name}
                    </span>
                    <span className="font-mono text-xs text-muted">
                      {uptimePct(uptimeDays[ps.project.id])}
                    </span>
                  </div>
                  <UptimeStrip days={uptimeDays[ps.project.id] ?? []} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
