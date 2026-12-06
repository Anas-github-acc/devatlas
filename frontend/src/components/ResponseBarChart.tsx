/* Response-time bar chart — hand-rolled (Batch 8).
 *
 * Replaced the Recharts version so the Overview's first paint no
 * longer downloads the Recharts chunk for five bars; Recharts now
 * loads only where it earns its weight (detail graph, Analytics).
 * The rules are unchanged from rounds 2/3/5/6/7: one bar per
 * project from the REAL latest check, fastest first; bars neutral
 * accent (slowest full-strength, the rest 55%); only a slow VALUE
 * label is amber; the slow threshold is shown in the header;
 * projects with no measured response are listed as "No data",
 * never an invented bar. Batch 7/8: agent-monitored local
 * services have real measurements and belong in the bars — a
 * laptop-off service does not (its last value is history), so it
 * joins the No data list with its honest status.
 */
import type { ProjectStatus } from "../lib/client.ts";
import { displayStatus, formatResponseMs } from "../lib/status.ts";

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

export default function ResponseBarChart({
  projects,
  slowThresholdMs,
}: {
  projects: ProjectStatus[];
  slowThresholdMs: number;
}) {
  const monitored = (ps: ProjectStatus) =>
    ps.check_url !== null || ps.local !== null;
  const measured: BarRow[] = projects
    .filter(
      (ps) =>
        monitored(ps) &&
        ps.latest_check?.response_ms != null &&
        displayStatus(ps).key !== "laptop_off",
    )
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

  const measuredIds = new Set(measured.map((r) => r.id));
  const noData = projects
    .filter((ps) => monitored(ps) && !measuredIds.has(ps.project.id))
    .map((ps) => ({
      name: ps.project.name,
      status: displayStatus(ps).label,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const max = measured.length > 0 ? Math.max(...measured.map((r) => r.ms)) : 0;
  const slowestId =
    measured.length > 0 ? measured[measured.length - 1].id : null;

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
          {projects.filter(monitored).length === 0
            ? "No monitored projects yet"
            : "No measured responses yet"}
        </p>
      ) : (
        <div
          className="mt-3"
          role="img"
          aria-label={`Slowest measured response ${formatResponseMs(max)}; ${noData.length} projects with no measured response`}
        >
          <ul className="flex flex-col">
            {measured.map((row) => (
              <li
                key={row.id}
                className="group flex h-[30px] items-center gap-3 rounded px-1 transition-colors duration-150 hover:bg-white/[0.04]"
                title={`${row.fullName} — ${row.label} · ${row.statusLabel}`}
              >
                <span className="w-[140px] shrink-0 truncate text-right text-xs text-slate-400">
                  {row.name}
                </span>
                <span className="relative h-4 min-w-0 flex-1">
                  <span
                    className="absolute inset-y-0 left-0 rounded-[3px] bg-[var(--color-accent)] transition-[width] duration-500 ease-out"
                    style={{
                      width: `${Math.max(1.5, (row.ms / max) * 100)}%`,
                      opacity: row.id === slowestId ? 1 : 0.55,
                    }}
                  />
                </span>
                <span
                  className={`w-16 shrink-0 font-mono text-xs ${
                    row.slow ? "text-amber-400" : "text-slate-300"
                  }`}
                >
                  {row.label}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex justify-between pr-16 pl-[152px] font-mono text-xs text-muted">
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
