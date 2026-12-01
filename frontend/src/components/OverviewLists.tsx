/* Bottom-row lists (redesign round 7, HRM anatomy) — the bottom row
 * of three lists under the project grid. Every row is real poller
 * data, never invented; empty states are honest. Needs attention
 * shows down projects with their consecutive failures; Not monitored
 * shows projects the poller cannot check (no live URL / local-only).
 * The third column is the existing ActivityFeed, reused unchanged. */
import { Link } from "react-router-dom";
import type { ProjectStatus } from "../lib/client.ts";
import { displayStatus, formatRelative } from "../lib/status.ts";

function ListCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="glass rounded-xl p-5">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        {title}
      </h2>
      <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function NeedsAttentionList({ downList }: { downList: ProjectStatus[] }) {
  return (
    <ListCard
      title="Needs attention"
      subtitle="Down right now · real poller data"
    >
      {downList.length === 0 ? (
        <p className="text-sm text-muted">Nothing down right now</p>
      ) : (
        <ul className="space-y-3">
          {downList.map((ps) => (
            <li
              key={ps.project.id}
              className="flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-white/[0.03]"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
              <Link
                to={`/projects/${ps.project.id}`}
                className="min-w-0 flex-1 truncate text-sm font-medium text-ink hover:text-accent-bright"
              >
                {ps.project.name}
              </Link>
              <span className="shrink-0 font-mono text-xs text-muted">
                {ps.consecutive_failures} failed ·{" "}
                {formatRelative(ps.latest_check?.checked_at ?? null)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </ListCard>
  );
}

export function NotMonitoredList({ projects }: { projects: ProjectStatus[] }) {
  const rows = projects
    .filter((ps) => {
      const key = displayStatus(ps).key;
      return key === "no_live_url" || key === "local_only";
    })
    .sort((a, b) => a.project.name.localeCompare(b.project.name));

  return (
    <ListCard
      title="Not monitored"
      subtitle="No live URL, or runs only on your laptop"
    >
      {rows.length === 0 ? (
        <p className="text-sm text-muted">
          Every project has a live URL
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((ps) => {
            const meta = displayStatus(ps);
            return (
              <li
                key={ps.project.id}
                className="flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-white/[0.03]"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-slate-400" />
                <Link
                  to={`/projects/${ps.project.id}`}
                  className="min-w-0 flex-1 truncate text-sm font-medium text-ink hover:text-accent-bright"
                >
                  {ps.project.name}
                </Link>
                <span className="shrink-0 rounded border border-line px-1.5 py-0.5 text-xs text-muted">
                  {meta.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </ListCard>
  );
}
