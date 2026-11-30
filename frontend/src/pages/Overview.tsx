import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ApiError,
  projectsApi,
  type OverviewData,
  type ProjectStatus,
} from "../lib/client.ts";
import { displayStatus, formatRelative } from "../lib/status.ts";
import ProjectCard from "../components/ProjectCard.tsx";
import ProjectModal from "../components/ProjectModal.tsx";
import CountUp from "../components/CountUp.tsx";
import { ErrorBox, buttonPrimary } from "../components/ui.tsx";

/* Stagger container — cards enter one after another (FleetFlow
 * style). Only opacity + transform, so it stays GPU-cheap. With
 * prefers-reduced-motion the entrance is skipped entirely. */
const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05 } },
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

  return (
    <div>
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
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-panel p-4">
            <p className="text-2xl font-semibold text-emerald-400">
              <CountUp value={summary.live} />
            </p>
            <p className="text-xs text-muted">Live</p>
          </div>
          <div className="rounded-lg border border-line bg-panel p-4">
            <p className="text-2xl font-semibold text-amber-400">
              <CountUp value={summary.warning} />
            </p>
            <p className="text-xs text-muted">Slow / cold start</p>
          </div>
          <div
            className={`rounded-lg border p-4 ${
              summary.down > 0 ? "border-red-900 bg-panel" : "border-line bg-panel"
            }`}
          >
            <p className="text-2xl font-semibold text-red-400">
              <CountUp value={summary.down} />
            </p>
            <p className="text-xs text-muted">Down</p>
          </div>
          <div className="rounded-lg border border-line bg-panel p-4">
            <p className="text-2xl font-semibold text-slate-400">
              <CountUp value={summary.unverified} />
            </p>
            <p className="text-xs text-muted">Unverified</p>
          </div>
        </div>
      ) : null}

      <ErrorBox message={error} />

      {loading ? (
        <p className="text-sm text-muted">Loading projects…</p>
      ) : !data || data.projects.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel p-8 text-center">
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
        <motion.div
          variants={container}
          initial={reduce ? false : "hidden"}
          animate="show"
          className="perspective-1000 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {sorted.map((ps) => (
            <ProjectCard
              key={ps.project.id}
              status={ps}
              onSelect={setSelected}
            />
          ))}
        </motion.div>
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
