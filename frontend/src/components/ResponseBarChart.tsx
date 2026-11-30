/* Response-time bar chart (redesign round 2, system round 3) — hand-rolled
 * SVG, no chart library. One bar per project from the REAL latest check
 * (Batch 2 poller data in the overview payload), fastest first.
 * A project whose latest check never measured a response — down, or
 * never checked — is drawn as a dashed "No data" row, never an
 * invented value. Linear scale, labelled max, so a cold-start spike
 * (e.g. SaveClip waking in ~18 s) reads honestly against the rest.
 * Round 3: bars are SEMANTIC (live = emerald, not brand teal — the
 * round-2 audit found brand and live blurred together), a faint track
 * sits behind every bar so the scale reads at a glance, and values /
 * axis labels are mono (data type, not prose type). */
import type { ProjectStatus } from "../lib/client.ts";
import { displayStatus, formatResponseMs } from "../lib/status.ts";

const ROW_H = 30;
const BAR_H = 16;
const LABEL_W = 148;
const VALUE_W = 64;
const PAD_TOP = 6;
const PAD_BOTTOM = 22;
const BAR_COLOR: Record<string, string> = {
  live: "#34d399",
  warning: "#fbbf24",
  down: "#f87171",
  unverified: "#94a3b8",
  nodata: "#94a3b8",
};

function truncate(name: string, max = 20): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

export default function ResponseBarChart({
  projects,
}: {
  projects: ProjectStatus[];
}) {
  const rows = projects
    .filter((ps) => ps.check_url !== null)
    .map((ps) => ({
      ps,
      ms: ps.latest_check?.response_ms ?? null,
    }))
    .sort((a, b) => {
      if (a.ms === null && b.ms === null) {
        return a.ps.project.name.localeCompare(b.ps.project.name);
      }
      if (a.ms === null) return 1;
      if (b.ms === null) return -1;
      return a.ms - b.ms;
    });

  const measured = rows.filter((r) => r.ms !== null).map((r) => r.ms as number);
  const max = measured.length > 0 ? Math.max(...measured) : 0;

  const W = 560;
  const H = PAD_TOP + rows.length * ROW_H + PAD_BOTTOM;
  const barAreaW = W - LABEL_W - VALUE_W;

  if (rows.length === 0) {
    return (
      <div>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          Response time
        </h3>
        <p className="mt-0.5 text-xs text-muted">
          Latest check per project — fastest first
        </p>
        <p className="mt-4 text-sm text-muted">
          No projects with a check URL yet
        </p>
      </div>
    );
  }

  return (
    <div>
      <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Response time
      </h3>
      <p className="mt-0.5 text-xs text-muted">
        Latest check per project — fastest first, real values only
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-3 w-full"
        role="img"
        aria-label={
          measured.length > 0
            ? `Slowest measured response ${formatResponseMs(max)}; ${rows.length - measured.length} projects with no measured response`
            : "No measured responses yet"
        }
      >
        {rows.map((row, i) => {
          const y = PAD_TOP + i * ROW_H;
          const meta = displayStatus(row.ps);
          const color = BAR_COLOR[meta.key] ?? "#94a3b8";
          const width =
            row.ms !== null && max > 0
              ? Math.max(2, (row.ms / max) * barAreaW)
              : 0;
          return (
            <g key={row.ps.project.id}>
              <text
                x={LABEL_W - 8}
                y={y + BAR_H / 2 + 4}
                textAnchor="end"
                className="fill-slate-300 text-xs"
              >
                {truncate(row.ps.project.name)}
              </text>
              {/* Faint track behind every row — the scale reads at a
                  glance instead of floating bars on empty space. */}
              <rect
                x={LABEL_W}
                y={y}
                width={barAreaW}
                height={BAR_H}
                rx={3}
                fill="#ffffff"
                fillOpacity={0.04}
              />
              {row.ms !== null ? (
                <rect
                  x={LABEL_W}
                  y={y}
                  width={width}
                  height={BAR_H}
                  rx={3}
                  fill={color}
                  fillOpacity={0.85}
                />
              ) : (
                <rect
                  x={LABEL_W}
                  y={y}
                  width={10}
                  height={BAR_H}
                  rx={3}
                  fill="none"
                  stroke="#475569"
                  strokeWidth={1}
                  strokeDasharray="3 2"
                />
              )}
              <text
                x={LABEL_W + barAreaW + 8}
                y={y + BAR_H / 2 + 4}
                className="fill-slate-300 font-mono text-xs"
              >
                {row.ms !== null ? formatResponseMs(row.ms) : "No data"}
              </text>
            </g>
          );
        })}
        {/* Axis: 0 at the bar start, max at the bar end. */}
        <text x={LABEL_W} y={H - 6} className="fill-slate-500 font-mono text-xs">
          0
        </text>
        {max > 0 ? (
          <text
            x={LABEL_W + barAreaW}
            y={H - 6}
            textAnchor="end"
            className="fill-slate-500 font-mono text-xs"
          >
            {formatResponseMs(max)}
          </text>
        ) : null}
      </svg>
      <p className="mt-1 text-xs text-muted">
        Down / never-checked projects never measure a response — shown as
        “No data”, never invented.
      </p>
    </div>
  );
}
