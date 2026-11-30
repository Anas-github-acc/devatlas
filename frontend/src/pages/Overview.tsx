import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ApiError,
  projectsApi,
  type CheckRow,
  type OverviewData,
  type ProjectStatus,
  type UptimeDay,
} from "../lib/client.ts";
import { displayStatus, formatRelative } from "../lib/status.ts";
import ProjectCard from "../components/ProjectCard.tsx";
import ProjectModal from "../components/ProjectModal.tsx";
import ActivityFeed from "../components/ActivityFeed.tsx";
import CountUp from "../components/CountUp.tsx";
import ResponseBarChart from "../components/ResponseBarChart.tsx";
import StatusMixBar from "../components/StatusMixBar.tsx";
import { ErrorBox, buttonPrimary, buttonSecondary } from "../components/ui.tsx";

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
  /* Round 5: "All systems live" would be a lie while projects sit
   * unmonitored — say so plainly instead. */
  const notMonitored = summary.no_live_url + summary.local_only;
  if (notMonitored > 0) {
    return `All monitored live · ${notMonitored} not monitored`;
  }
  return "All systems live";
}

/* Code XR V14 reel: the dashboard greets its owner. Time-aware,
 * client-local; the date is real (never a placeholder). */
function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return "Working late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

const dateLine = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
}).format(new Date());

export default function Overview() {
  const reduce = useReducedMotion();
  const [data, setData] = useState<OverviewData | null>(null);
  const [history, setHistory] = useState<Record<number, CheckRow[]>>({});
  const [uptimeDays, setUptimeDays] = useState<Record<number, UptimeDay[]>>(
    {},
  );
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
      // 90-day uptime per project — real check rows, one call per
      // project, same allSettled pattern: a single failure must not
      // break the page, and a missing strip shows the honest
      // "No uptime history yet" state instead of fake days.
      const uptimeResults = await Promise.allSettled(
        d.projects.map((ps) => projectsApi.uptimeDays(ps.project.id, 90)),
      );
      const nextUptime: Record<number, UptimeDay[]> = {};
      uptimeResults.forEach((r, i) => {
        if (r.status === "fulfilled") {
          nextUptime[d.projects[i].project.id] = r.value;
        }
      });
      setUptimeDays(nextUptime);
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

  /* Worst outage, for the Down tile's context line — real poller data
   * (consecutive failures), never invented. */
  const worstDown = useMemo(() => {
    if (downList.length === 0) return null;
    return [...downList].sort(
      (a, b) => b.consecutive_failures - a.consecutive_failures,
    )[0];
  }, [downList]);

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
        {
          key: "no_live_url",
          count: summary.no_live_url,
          className: "bg-slate-400",
        },
        {
          key: "local_only",
          count: summary.local_only,
          className: "bg-slate-500",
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
            {/* Eyebrow: greeting + real date, mono micro-label. */}
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
              {greeting()}, Khalid · {dateLine}
            </p>
            <h1 className="mt-1 text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              Overview
            </h1>
            <p className="mt-1 text-sm text-body">
              {loading
                ? "Loading…"
                : summary
                  ? `${headline(summary)} · ${summary.total} project${summary.total === 1 ? "" : "s"} in your atlas`
                  : "No projects yet"}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="font-mono text-xs text-muted">
              Updated{" "}
              {newestCheck ? formatRelative(newestCheck) : "never"}
            </span>
            {/* ONE primary action per view (Add project). Refresh is
                secondary — round 2 had two solid buttons. */}
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={loading || refreshing}
              className={buttonSecondary}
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
            {/* KPI band — round 3: numbers 32px tabular (the old 24px
                was the same size as the page title, so nothing stood
                out), labels as uppercase micro-labels, and a context
                line under each number — comparison is comprehension,
                and every context line is real payload data.
                Round 5: six tiles, not four — the summary now counts
                the unmonitored states separately (No live URL, Local
                only) instead of hiding them inside "Unverified". */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <div className="glass rounded-xl p-4">
                <p className="tnum text-[32px] font-semibold leading-none text-emerald-400">
                  <CountUp value={summary.live} />
                </p>
                <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Live
                </p>
                <p className="mt-1 text-xs text-body">
                  of {summary.total} project{summary.total === 1 ? "" : "s"}
                </p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="tnum text-[32px] font-semibold leading-none text-amber-400">
                  <CountUp value={summary.warning} />
                </p>
                <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Slow / cold start
                </p>
                <p className="mt-1 text-xs text-body">
                  {summary.warning === 0
                    ? "none right now"
                    : `${summary.warning} right now`}
                </p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="tnum text-[32px] font-semibold leading-none text-red-400">
                  <CountUp value={summary.down} />
                </p>
                <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Down
                </p>
                <p className="mt-1 truncate text-xs text-body">
                  {worstDown
                    ? `worst: ${worstDown.project.name} · ${worstDown.consecutive_failures} failed`
                    : "none right now"}
                </p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="tnum text-[32px] font-semibold leading-none text-slate-400">
                  <CountUp value={summary.unverified} />
                </p>
                <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Unverified
                </p>
                <p className="mt-1 text-xs text-body">
                  {summary.unverified === 0
                    ? "all verified"
                    : "never checked"}
                </p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="tnum text-[32px] font-semibold leading-none text-slate-400">
                  <CountUp value={summary.no_live_url} />
                </p>
                <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  No live URL
                </p>
                <p className="mt-1 text-xs text-body">
                  {summary.no_live_url === 0
                    ? "every project has a URL"
                    : "no URL to check"}
                </p>
              </div>
              <div className="glass rounded-xl p-4">
                <p className="tnum text-[32px] font-semibold leading-none text-slate-400">
                  <CountUp value={summary.local_only} />
                </p>
                <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Local only
                </p>
                <p className="mt-1 text-xs text-body">
                  {summary.local_only === 0
                    ? "none local-only"
                    : "runs on your laptop"}
                </p>
              </div>
            </div>
            {/* Atlas health bar — the same real summary counts as a
                proportion strip. Hidden when there is nothing to show. */}
            {summary.total > 0 ? (
              <div
                className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-panel-2"
                role="img"
                aria-label={`${summary.live} live, ${summary.warning} slow, ${summary.down} down, ${summary.unverified} unverified, ${summary.no_live_url} without a live URL, ${summary.local_only} local-only`}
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

        {/* Attention bar — down projects only, real poller data.
            Round 5: the big red block is gone (red in four places
            made it noise). One compact line on --down-bg: count,
            names, consecutive failures. Red stays rare, so it reads. */}
        {downList.length > 0 ? (
          <section
            aria-label="Needs attention"
            className="mb-6 rounded-lg border border-line bg-down-bg px-4 py-2.5"
          >
            <p className="text-sm">
              <span className="font-semibold text-red-300">
                {downList.length} down:{" "}
              </span>
              {downList.map((ps, i) => (
                <span key={ps.project.id}>
                  {i > 0 ? ", " : ""}
                  <span className="font-medium text-ink">
                    {ps.project.name}
                  </span>
                  <span className="text-muted">
                    {" "}
                    ({ps.consecutive_failures} failed)
                  </span>
                </span>
              ))}
            </p>
          </section>
        ) : null}

        {/* Analytics — bar chart + status mix bar (redesign round 4):
            real data only, hand-rolled SVG/CSS, no chart library. The
            round-2 donut is gone — research §4: angle/area are judged
            poorly, a stacked bar reads length, the accurate channel. */}
        {data && summary ? (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: "easeOut", delay: 0.15 }}
            className="mb-6 grid gap-4 lg:grid-cols-5"
          >
            <div className="glass rounded-xl p-5 lg:col-span-3">
              <ResponseBarChart
                projects={data.projects}
                slowThresholdMs={data.slow_threshold_ms ?? 2000}
              />
            </div>
            <div className="glass rounded-xl p-5 lg:col-span-2">
              <StatusMixBar summary={summary} />
            </div>
          </motion.div>
        ) : null}
      </motion.div>

      <ErrorBox message={error} />

      {loading && !data ? (
        /* Skeleton loading (round 3) — the old plain "Loading
           projects…" text told the user nothing about what was
           coming. Skeleton blocks in the page's own shape; a spinner
           would be worse. */
        <div aria-label="Loading projects" aria-busy="true">
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-[104px] animate-pulse rounded-xl bg-surface"
              />
            ))}
          </div>
          <div className="mb-6 h-[280px] animate-pulse rounded-xl bg-surface" />
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[220px] animate-pulse rounded-xl bg-surface"
              />
            ))}
          </div>
        </div>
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
                uptimeDays={uptimeDays[ps.project.id]}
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
