/* Response-time bar chart (redesign round 6) — Recharts now, the same
 * rules as the hand-rolled SVG it replaces (rounds 2/3/5): one bar per
 * project from the REAL latest check (Batch 2 poller data in the
 * overview payload), fastest first. Bars are NEUTRAL (accent at
 * reduced emphasis); only the VALUE label is coloured, and only when
 * the poller classified it slow. The slow threshold the poller uses
 * is shown in the header ("Slow > 2 s") instead of hiding the
 * definition. A project whose latest check never measured a response
 * — down, or never checked — is listed below the chart as "No data",
 * never an invented bar. Linear scale, labelled max, so a cold-start
 * spike (e.g. SaveClip waking in ~18 s) reads honestly against the
 * rest. */
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ProjectStatus } from "../lib/client.ts";
import { displayStatus, formatResponseMs } from "../lib/status.ts";

const ROW_H = 30;
const BAR_H = 16;

function formatThreshold(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(0)} s` : `${ms} ms`;
}

function truncate(name: string, max = 20): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

interface BarRow {
  id: number;
  name: string;
  fullName: string;
  ms: number;
  label: string;
  slow: boolean;
  statusLabel: string;
}

/* The tooltip is a plain DOM node, so Tailwind classes apply. It shows
 * the project, the measured response, and the poller's status — the
 * same facts the old SVG's title text carried. */
function ResponseTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: BarRow }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-md border border-line bg-raised px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-ink">{row.fullName}</p>
      <p className="mt-0.5 font-mono text-muted">
        {row.label} · {row.statusLabel}
      </p>
    </div>
  );
}

export default function ResponseBarChart({
  projects,
  slowThresholdMs,
}: {
  projects: ProjectStatus[];
  slowThresholdMs: number;
}) {
  const measured: BarRow[] = projects
    .filter((ps) => ps.check_url !== null && ps.latest_check?.response_ms != null)
    .map((ps) => {
      const meta = displayStatus(ps);
      const ms = ps.latest_check!.response_ms!;
      return {
        id: ps.project.id,
        name: truncate(ps.project.name),
        fullName: ps.project.name,
        ms,
        label: formatResponseMs(ms),
        slow: meta.key === "warning",
        statusLabel: meta.label,
      };
    })
    .sort((a, b) => a.ms - b.ms);

  const noData = projects
    .filter((ps) => ps.check_url !== null && ps.latest_check?.response_ms == null)
    .map((ps) => ({
      name: ps.project.name,
      status: displayStatus(ps).label,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const max = measured.length > 0 ? Math.max(...measured.map((r) => r.ms)) : 0;

  /* Round 7 (HRM anatomy): the single slowest project renders at
   * full accent strength; every other bar stays muted at 55%. The
   * round-5 rule is kept — only a slow VALUE label is amber. */
  const slowestId =
    measured.length > 0 ? measured[measured.length - 1].id : null;

  /* The value label is drawn by Recharts' LabelList; the content
   * function receives the row index, so a slow row's label can be
   * amber while every other label stays neutral — the round-5 rule,
   * kept exactly. */
  const renderValueLabel = (props: {
    x?: number | string;
    y?: number | string;
    width?: number | string;
    height?: number | string;
    index?: number;
  }) => {
    const row = props.index !== undefined ? measured[props.index] : undefined;
    const x = props.x !== undefined ? Number(props.x) : undefined;
    const y = props.y !== undefined ? Number(props.y) : undefined;
    if (!row || x === undefined || y === undefined) return null;
    const w = props.width !== undefined ? Number(props.width) : 0;
    const h = props.height !== undefined ? Number(props.height) : BAR_H;
    return (
      <text
        x={x + w + 8}
        y={y + h / 2 + 4}
        fill={row.slow ? "#fbbf24" : "#cbd5e1"}
        fontSize={12}
        fontFamily="JetBrains Mono, monospace"
      >
        {row.label}
      </text>
    );
  };

  return (
    <div>
      <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Response time
      </h3>
      <p className="mt-0.5 text-xs text-muted">
        Latest check per project — fastest first, real values only ·
        Slow &gt; {formatThreshold(slowThresholdMs)}
      </p>
      {measured.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          {projects.filter((ps) => ps.check_url !== null).length === 0
            ? "No projects with a check URL yet"
            : "No measured responses yet"}
        </p>
      ) : (
        <div
          className="mt-3"
          role="img"
          aria-label={`Slowest measured response ${formatResponseMs(max)}; ${noData.length} projects with no measured response`}
        >
          <ResponsiveContainer width="100%" height={measured.length * ROW_H + 8}>
            <BarChart
              data={measured}
              layout="vertical"
              margin={{ top: 0, right: 70, bottom: 0, left: 0 }}
            >
              <XAxis type="number" domain={[0, max]} hide />
              <YAxis
                type="category"
                dataKey="name"
                width={148}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "#94a3b8", fontSize: 12 }}
              />
              <Tooltip
                content={<ResponseTooltip />}
                cursor={{ fill: "rgba(255,255,255,0.04)" }}
              />
              <Bar dataKey="ms" barSize={BAR_H} radius={[3, 3, 3, 3]} isAnimationActive={false}>
                {measured.map((row) => (
                  <Cell
                    key={row.id}
                    fill="var(--color-accent)"
                    fillOpacity={row.id === slowestId ? 1 : 0.55}
                  />
                ))}
                <LabelList dataKey="ms" content={renderValueLabel} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-1 flex justify-between pl-[148px] font-mono text-xs text-muted">
            <span>0</span>
            <span>{formatResponseMs(max)}</span>
          </div>
        </div>
      )}
      {noData.length > 0 ? (
        <p className="mt-2 text-xs text-muted">
          No data:{" "}
          {noData.map((d, i) => (
            <span key={d.name}>
              {i > 0 ? ", " : ""}
              <span className="text-body">{d.name}</span> ({d.status})
            </span>
          ))}
        </p>
      ) : null}
      <p className="mt-1 text-xs text-muted">
        Slowest bar is full-strength; the rest are muted. Only a slow
        value is amber. Down / never-checked projects never measure a
        response — shown as “No data”, never invented.
      </p>
    </div>
  );
}
