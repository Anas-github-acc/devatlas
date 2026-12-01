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
import { displayStatus, formatRelative, formatResponseMs } from "../lib/status.ts";
import ProjectCard from "../components/ProjectCard.tsx";
import ProjectModal from "../components/ProjectModal.tsx";
import ActivityFeed from "../components/ActivityFeed.tsx";
import AnalyticsTab from "../components/AnalyticsTab.tsx";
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

type Tab = "overview" | "analytics";
type PeriodDays = 7 | 30 | 90;
const PERIODS: PeriodDays[] = [7, 30, 90];

/* KPI tile icons (round 6, square-ui style icon tile) — plain inline
 * SVG strokes, never emoji. */
function IconCheck() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="m3 8.5 3.2 3L13 4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function IconClock() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 4.5V8l2.5 1.5" strokeLinecap="round" />
    </svg>
  );
}
function IconAlert() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="M8 1.5 15 13.5H1L8 1.5Z" strokeLinejoin="round" />
      <path d="M8 6v3.5" strokeLinecap="round" />
      <circle cx="8" cy="11.8" r="0.4" fill="currentColor" stroke="none" />
    </svg>
  );
}
function IconQuestion() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="M6.2 6a2 2 0 1 1 2.8 1.9c-.7.3-1 .8-1 1.6" strokeLinecap="round" />
      <circle cx="8" cy="12.2" r="0.4" fill="currentColor" stroke="none" />
    </svg>
  );
}
function IconLink() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="M6.5 9.5a3 3 0 0 0 4.2 0l1.8-1.8a3 3 0 0 0-4.2-4.2l-1 1" strokeLinecap="round" />
      <path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.5 8.3a3 3 0 0 0 4.2 4.2l1-1" strokeLinecap="round" />
    </svg>
  );
}
function IconLaptop() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <rect x="2.5" y="3" width="11" height="8" rx="1" />
      <path d="M1.5 13.5h13" strokeLinecap="round" />
    </svg>
  );
}

/* KPI tile (round 6) — count-up number + icon tile, micro-label, and
 * a designed footer: the context line plus an outline badge carrying
 * one more real number (avg 24h uptime, slowest response, worst
 * failures). No delta badge: a vs-previous-period comparison is not
 * computable from the current payload, and it is never faked — that
 * waits for Batch 6's historical summaries. */
function KpiTile({
  value,
  label,
  context,
  badge,
  tone,
  icon,
}: {
  value: number;
  label: string;
  context: string;
  badge?: string | null;
  tone: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="glass rounded-xl p-4">
      <div className="flex items-start justify-between gap-2">
        <p className={`tnum text-[32px] font-semibold leading-none ${tone}`}>
          <CountUp value={value} />
        </p>
        <span className="rounded-md bg-panel-2 p-2 text-muted" aria-hidden="true">
          {icon}
        </span>
      </div>
      <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
        {label}
      </p>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2">
        <p className="min-w-0 truncate text-xs text-body">{context}</p>
        {badge ? (
          <span className="shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted">
            {badge}
          </span>
        ) : null}
      </div>
    </div>
  );
}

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
  /* Round 6: Overview / Analytics tabs + one period selector driving
   * the whole page (card uptime strips and the Analytics charts). */
  const [tab, setTab] = useState<Tab>("overview");
  const [periodDays, setPeriodDays] = useState<PeriodDays>(90);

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
      // Uptime per project for the selected period — real check rows,
      // one call per project, same allSettled pattern: a single
      // failure must not break the page, and a missing strip shows
      // the honest "No uptime history yet" state instead of fake days.
      const uptimeResults = await Promise.allSettled(
        d.projects.map((ps) => projectsApi.uptimeDays(ps.project.id, periodDays)),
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
  }, [periodDays]);

  useEffect(() => {
    void load();
  }, [load]);

  /* The command palette's check-now asks for a refresh without
   * knowing which page is open — listen for it here. */
  useEffect(() => {
    const onRefresh = () => void load(true);
    window.addEventListener("devatlas:refresh", onRefresh);
    return () => window.removeEventListener("devatlas:refresh", onRefresh);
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

  /* Slowest measured project, for the Slow tile's badge — the latest
   * real response, never invented. */
  const slowestSlow = useMemo(() => {
    const slow = data?.projects.filter(
      (ps) =>
        displayStatus(ps).key === "warning" &&
        ps.latest_check?.response_ms != null,
    ) ?? [];
    if (slow.length === 0) return null;
    return [...slow].sort(
      (a, b) =>
        (b.latest_check!.response_ms ?? 0) -
        (a.latest_check!.response_ms ?? 0),
    )[0];
  }, [data]);

  /* Average 24h uptime across projects that have one — the Live
   * tile's badge. Null when no project has a measured uptime. */
  const avgUptime24h = useMemo(() => {
    if (!data) return null;
    const values = data.projects
      .map((ps) => ps.uptime_24h.uptime_pct)
      .filter((v): v is number => v !== null && v !== undefined);
    if (values.length === 0) return null;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }, [data]);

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

  const tabButton = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm ${
      active
        ? "bg-raised font-medium text-ink shadow-sm"
        : "text-muted hover:text-ink"
    }`;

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
              {summary
                ? `${headline(summary)} · ${summary.total} project${summary.total === 1 ? "" : "s"} in your atlas`
                : loading
                  ? "Loading…"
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

        {/* Round 6: Overview / Analytics tabs (shadcn-admin pattern)
            + one period selector driving the whole page. */}
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <div
            className="flex items-center gap-1 rounded-lg border border-line bg-panel-2 p-1"
            role="tablist"
            aria-label="Overview sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "overview"}
              onClick={() => setTab("overview")}
              className={tabButton(tab === "overview")}
            >
              Overview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "analytics"}
              onClick={() => setTab("analytics")}
              className={tabButton(tab === "analytics")}
            >
              Analytics
            </button>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs text-muted">Period</span>
            <div
              className="flex items-center gap-1 rounded-md border border-line bg-panel-2 p-0.5"
              role="group"
              aria-label="Period"
            >
              {PERIODS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setPeriodDays(d)}
                  aria-pressed={periodDays === d}
                  className={`rounded px-2.5 py-1 font-mono text-xs ${
                    periodDays === d
                      ? "bg-raised font-medium text-ink"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Attention bar — down projects only, real poller data.
            Round 5: the big red block is gone (red in four places
            made it noise). One compact line on --down-bg: count,
            names, consecutive failures. Red stays rare, so it reads.
            Round 6: pulsing status dot (update-banner pattern) +
            a "View incidents" action; each down name links to its
            detail page. */}
        {downList.length > 0 ? (
          <section
            aria-label="Needs attention"
            className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-down-bg px-4 py-2.5"
          >
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-400" />
            </span>
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-semibold text-red-300">
                {downList.length} down:{" "}
              </span>
              {downList.map((ps, i) => (
                <span key={ps.project.id}>
                  {i > 0 ? ", " : ""}
                  <Link
                    to={`/projects/${ps.project.id}`}
                    className="font-medium text-ink hover:text-accent-bright"
                  >
                    {ps.project.name}
                  </Link>
                  <span className="text-muted">
                    {" "}
                    ({ps.consecutive_failures} failed)
                  </span>
                </span>
              ))}
            </p>
            <Link
              to="/incidents"
              className="shrink-0 rounded-md border border-line bg-white/[0.03] px-3 py-1.5 text-sm font-medium text-ink hover:bg-white/[0.06]"
            >
              View incidents
            </Link>
          </section>
        ) : null}

        {tab === "overview" && summary ? (
          <div className="mb-6">
            {/* KPI band — round 3: numbers 32px tabular (the old 24px
                was the same size as the page title, so nothing stood
                out), labels as uppercase micro-labels, and a context
                line under each number — comparison is comprehension,
                and every context line is real payload data.
                Round 5: six tiles, not four — the summary now counts
                the unmonitored states separately (No live URL, Local
                only) instead of hiding them inside "Unverified".
                Round 6: icon tile + designed footer with an outline
                badge carrying one more real number. */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <KpiTile
                value={summary.live}
                label="Live"
                context={`of ${summary.total} project${summary.total === 1 ? "" : "s"}`}
                badge={
                  avgUptime24h !== null
                    ? `avg 24h uptime ${avgUptime24h.toFixed(1)}%`
                    : null
                }
                tone="text-emerald-400"
                icon={<IconCheck />}
              />
              <KpiTile
                value={summary.warning}
                label="Slow / cold start"
                context={
                  summary.warning === 0
                    ? "none right now"
                    : `${summary.warning} right now`
                }
                badge={
                  slowestSlow
                    ? `slowest ${slowestSlow.project.name} · ${formatResponseMs(slowestSlow.latest_check!.response_ms)}`
                    : null
                }
                tone="text-amber-400"
                icon={<IconClock />}
              />
              <KpiTile
                value={summary.down}
                label="Down"
                context={worstDown ? "needs attention" : "none right now"}
                badge={
                  worstDown
                    ? `${worstDown.project.name} · ${worstDown.consecutive_failures}`
                    : null
                }
                tone="text-red-400"
                icon={<IconAlert />}
              />
              <KpiTile
                value={summary.unverified}
                label="Unverified"
                context={
                  summary.unverified === 0 ? "all verified" : "never checked"
                }
                tone="text-slate-400"
                icon={<IconQuestion />}
              />
              <KpiTile
                value={summary.no_live_url}
                label="No live URL"
                context={
                  summary.no_live_url === 0
                    ? "every project has a URL"
                    : "no URL to check"
                }
                tone="text-slate-400"
                icon={<IconLink />}
              />
              <KpiTile
                value={summary.local_only}
                label="Local only"
                context={
                  summary.local_only === 0
                    ? "none local-only"
                    : "runs on your laptop"
                }
                tone="text-slate-400"
                icon={<IconLaptop />}
              />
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

        {/* Analytics — bar chart + status mix bar (redesign round 4):
            real data only, Recharts since round 6, no hand-rolled SVG.
            The round-2 donut is gone — research §4: angle/area are
            judged poorly, a stacked bar reads length, the accurate
            channel. */}
        {tab === "overview" && data && summary ? (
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

        {tab === "analytics" && data ? (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: "easeOut", delay: 0.1 }}
            className="mb-6"
          >
            <AnalyticsTab
              data={data}
              uptimeDays={uptimeDays}
              periodDays={periodDays}
            />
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
      ) : tab === "overview" ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* Round 6: hairline-grid treatment for the project cards
              (shadcndashboard "lyra" style) — 1px hairlines on a
              border-coloured background instead of gaps + borders.
              See .hairline-grid in index.css. */}
          <motion.div
            variants={container}
            initial={reduce ? false : "hidden"}
            animate="show"
            className="hairline-grid perspective-1000 grid sm:grid-cols-2"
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
      ) : null}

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
