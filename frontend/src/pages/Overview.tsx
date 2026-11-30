import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ApiError,
  projectsApi,
  type CheckRow,
  type OverviewData,
  type ProjectStatus,
} from "../lib/client.ts";
import { displayStatus, formatRelative } from "../lib/status.ts";
import ProjectCard from "../components/ProjectCard.tsx";
import ProjectModal from "../components/ProjectModal.tsx";
import ActivityFeed from "../components/ActivityFeed.tsx";
import CountUp from "../components/CountUp.tsx";
import ResponseBarChart from "../components/ResponseBarChart.tsx";
import StatusDonut from "../components/StatusDonut.tsx";
import { ErrorBox, buttonPrimary } from "../components/ui.tsx";

/* Stagger container — cards fan in on a curved arc (FleetFlow reel
 * style: the arc comes from each card's rotateY in cardVariants) and
 * settle staggered into the grid. Only opacity + transform, so it
 * stays GPU-cheap. With prefers-reduced-motion the entrance is
 * skipped entirely. */
const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
};

function headline(summary: OverviewData["summary"]): string {
  if (summary.down > 0) {
    return `${summary.down} down — needs attention`;
  }
  if (summary.warning > 0) {
    return `All up, ${summary.warning} slow`;
  }
  if (summary.unverified > 0) {
    return `All live, ${summary.unverified} unverified`;
  }
  return "All systems live";
}

export default function Overview() {
  const reduce = useReducedMotion();
  const [data, setData] = useState<OverviewData | null>(null);
  const [history, setHistory] = useState<Record<number, CheckRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ProjectStatus | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const d = await projectsApi.overview();
      setData(d);
      // Keep the open modal in sync with fresh data.
      setSelected((prev) => {
        if (!prev) return prev;
        return (
          d.projects.find((p) => p.project.id === prev.project.id) ?? prev
        );
      });
      // Response history for the card sparklines — real check rows,
      // one call per project; a single failure must not break the
      // page, so allSettled and a missing history shows the honest
      // "Not enough history yet" state instead of a fake line.
      const results = await Promise.allSettled(
        d.projects.map((ps) => projectsApi.checks(ps.project.id, 24)),
      );
      const next: Record<number, CheckRow[]> = {};
      results.forEach((r, i) => {
        if (r.status === "fulfilled") {
          next[d.projects[i].project.id] = r.value;
        }
      });
      setHistory(next);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load projects",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(() => {
    if (!data) return [];
    return [...data.projects].sort((a, b) => {
      const rank = displayStatus(a).rank - displayStatus(b).rank;
      if (rank !== 0) return rank;
      return a.project.name.localeCompare(b.project.name);
    });
  }, [data]);

  const downList = useMemo(
    () => sorted.filter((ps) => displayStatus(ps).key === "down"),
    [sorted],
  );

  const newestCheck = useMemo(() => {
    if (!data) return null;
    let newest: string | null = null;
    for (const item of data.projects) {
      const at = item.latest_check?.checked_at;
      if (at && (!newest || at > newest)) newest = at;
    }
    return newest;
  }, [data]);

  const summary = data?.summary;
  const segments = summary
    ? [
        { key: "live", count: summary.live, className: "bg-emerald-400" },
        { key: "warning", count: summary.warning, className: "bg-amber-400" },
        { key: "down", count: summary.down, className: "bg-red-400" },
        {
          key: "unverified",
          count: summary.unverified,
          className: "bg-slate-400",
        },
      ].filter((s) => s.count > 0)
    : [];

  return (
    <div className="perspective-1000">
      {/* FleetFlow entrance: the whole dashboard appears small and
          3D-tilted, then straightens and scales up. Transform +
          opacity only. */}
      <motion.div
        initial={
          reduce ? false : { opacity: 0, scale: 0.97, rotateX: 4 }
        }
        animate={{ opacity: 1, scale: 1, rotateX: 0 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
      >
        <div className="mb-6 flex flex-wrap items-end gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              Overview
            </h1>
            <p className="text-sm text-muted">
              {loading
                ? "Loading…"
                : summary
                  ? `${headline(summary)} · ${summary.total} project${summary.total === 1 ? "" : "s"} in your atlas`
                  : "No projects yet"}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="text-xs text-muted">
              Updated{" "}
              {newestCheck ? formatRelative(newestCheck) : "never"}
            </span>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={loading || refreshing}
              className={buttonPrimary}
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <Link to="/projects/new" className={buttonPrimary}>
              Add project
            </Link>
          </div>
        </div>

        {summary ? (
          <div className="mb-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="glass rounded-xl p-4">
                <p className="text-2xl font-semibold text-emerald-400">
                  <CountUp value={summary.live} />
                </p>
                <p className="text-xs text-muted">Live</p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="text-2xl font-semibold text-amber-400">
                  <CountUp value={summary.warning} />
                </p>
                <p className="text-xs text-muted">Slow / cold start</p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="text-2xl font-semibold text-red-400">
                  <CountUp value={summary.down} />
                </p>
                <p className="text-xs text-muted">Down</p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="text-2xl font-semibold text-slate-400">
                  <CountUp value={summary.unverified} />
                </p>
                <p className="text-xs text-muted">Unverified</p>
              </div>
            </div>
            {/* Atlas health bar — the same real summary counts as a
                proportion strip. Hidden when there is nothing to show. */}
            {summary.total > 0 ? (
              <div
                className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-panel-2"
                role="img"
                aria-label={`${summary.live} live, ${summary.warning} slow, ${summary.down} down, ${summary.unverified} unverified`}
              >
                {segments.map((s) => (
                  <span
                    key={s.key}
                    className={s.className}
                    style={{
                      width: `${(s.count / summary.total) * 100}%`,
                    }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Attention box — down projects only, real poller data:
            consecutive failures + the poller's own note. */}
        {downList.length > 0 ? (
          <section
            aria-label="Needs attention"
            className="glass-down mb-6 rounded-xl p-5"
          >
            <h2 className="text-base font-semibold text-red-300">
              {downList.length} down — needs attention
            </h2>
            <ul className="mt-3 space-y-2">
              {downList.map((ps) => (
                <li
                  key={ps.project.id}
                  className="flex flex-wrap items-baseline gap-x-3 text-sm"
                >
                  <span className="font-medium text-ink">
                    {ps.project.name}
                  </span>
                  <span className="text-red-300">
                    {ps.consecutive_failures} failed in a row
                  </span>
                  <span className="text-muted">
                    last checked{" "}
                    {formatRelative(ps.latest_check?.checked_at ?? null)}
                  </span>
                  {ps.latest_check?.note ? (
                    <span
                      className="w-full truncate text-xs text-muted"
                      title={ps.latest_check.note}
                    >
                      {ps.latest_check.note}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Analytics — bar chart + donut (redesign round 2): real
            data only, hand-rolled SVG, no chart library. */}
        {data && summary ? (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: "easeOut", delay: 0.15 }}
            className="mb-6 grid gap-4 lg:grid-cols-5"
          >
            <div className="glass rounded-xl p-5 lg:col-span-3">
              <ResponseBarChart projects={data.projects} />
            </div>
            <div className="glass rounded-xl p-5 lg:col-span-2">
              <StatusDonut summary={summary} />
            </div>
          </motion.div>
        ) : null}
      </motion.div>

      <ErrorBox message={error} />

      {loading ? (
        <p className="text-sm text-muted">Loading projects…</p>
      ) : !data || data.projects.length === 0 ? (
        <div className="glass rounded-xl p-8 text-center">
          <p className="text-base font-medium text-ink">No projects yet</p>
          <p className="mt-1 text-sm text-muted">
            Add your first project — its live URL, repo and host — and
            DevAtlas will keep it in one place.
          </p>
          <Link
            to="/projects/new"
            className={`mt-4 inline-block ${buttonPrimary}`}
          >
            Add your first project
          </Link>
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <motion.div
            variants={container}
            initial={reduce ? false : "hidden"}
            animate="show"
            className="perspective-1000 grid gap-4 sm:grid-cols-2"
          >
            {sorted.map((ps, i) => (
              <ProjectCard
                key={ps.project.id}
                status={ps}
                history={history[ps.project.id]}
                index={i}
                onSelect={setSelected}
              />
            ))}
          </motion.div>
          <div className="lg:sticky lg:top-6">
            <ActivityFeed items={data.projects} />
          </div>
        </div>
      )}

      <AnimatePresence>
        {selected ? (
          <ProjectModal
            status={selected}
            onClose={() => setSelected(null)}
            onChecked={() => void load(true)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
