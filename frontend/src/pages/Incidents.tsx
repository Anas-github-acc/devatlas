/* Incidents (Batch 4) — the page the sidebar promised since round 2.
 *
 * Hierarchy is the design: active alerts first and loud (severity
 * edge, ticking duration, four actions), history below and calm
 * (BoardUI table, mono times). An empty active list is a designed
 * "all clear", never a blank. Data refreshes on the poller's 30 s
 * rhythm; durations tick every second while anything is active. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  RiAlertLine,
  RiCheckboxCircleFill,
  RiHistoryLine,
  RiRefreshLine,
  RiTimerLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/base/segmented-control/segmented-control";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { StatCards, type Stat } from "@/components/application/dashboard/stat-cards";
import { toast } from "@/components/base/toast/toast";
import { cx } from "@/utils/cx";
import {
  ApiError,
  incidentsApi,
  projectsApi,
  type IncidentRow,
  type IncidentSummary,
} from "../lib/client.ts";
import { formatDuration, formatRelative } from "../lib/status.ts";
import IncidentFeed from "../components/incidents/IncidentFeed.tsx";
import IncidentHistoryTable from "../components/incidents/IncidentHistoryTable.tsx";

type Filter = "all" | "active" | "resolved";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "resolved", label: "Resolved" },
];

function notifySidebar() {
  window.dispatchEvent(new Event("devatlas:incidents-changed"));
}

export default function Incidents() {
  const reduceMotion = useReducedMotion();
  const [summary, setSummary] = useState<IncidentSummary | null>(null);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  // Batch 6: the project detail page links here with ?project=<id>
  // so its incident history opens pre-filtered.
  const [searchParams] = useSearchParams();
  const [projectFilter, setProjectFilter] = useState<number | null>(() => {
    const raw = searchParams.get("project");
    const parsed = raw === null ? NaN : Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const mounted = useRef(true);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [s, list] = await Promise.all([
        incidentsApi.summary(),
        incidentsApi.list("all", 200),
      ]);
      if (!mounted.current) return;
      setSummary(s);
      setIncidents(list.incidents);
      setError(null);
      setUpdatedAt(Date.now());
    } catch (e) {
      if (!mounted.current) return;
      setError(
        e instanceof ApiError ? e.message : "Could not load incidents",
      );
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    const poll = setInterval(() => void load(true), 30_000);
    return () => {
      mounted.current = false;
      clearInterval(poll);
    };
  }, [load]);

  const active = useMemo(
    () => incidents.filter((i) => i.status !== "resolved"),
    [incidents],
  );
  const resolved = useMemo(
    () => incidents.filter((i) => i.status === "resolved"),
    [incidents],
  );

  /* Ticking clock only while something is active. */
  useEffect(() => {
    if (active.length === 0) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active.length]);

  const projectsPresent = useMemo(() => {
    const seen = new Map<number, string>();
    for (const inc of incidents) seen.set(inc.project_id, inc.project_name);
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [incidents]);

  const visibleActive = useMemo(
    () =>
      projectFilter === null
        ? active
        : active.filter((i) => i.project_id === projectFilter),
    [active, projectFilter],
  );
  const visibleResolved = useMemo(
    () =>
      projectFilter === null
        ? resolved
        : resolved.filter((i) => i.project_id === projectFilter),
    [resolved, projectFilter],
  );

  const downNames = useMemo(
    () =>
      active
        .filter((i) => i.kind === "down")
        .map((i) => i.project_name),
    [active],
  );

  const stats: Stat[] = summary
    ? [
        {
          icon: RiAlertLine,
          label: "Active incidents",
          value: String(summary.active),
          delta:
            summary.down_now > 0 ? `${summary.down_now} down` : "none down",
          deltaColor: summary.down_now > 0 ? "rose" : "lime",
          tone: "blue",
          caption: "Right now",
          hint: "Open and acknowledged incidents across every monitored project. The pill counts projects that are down at this moment.",
        },
        {
          icon: RiCheckboxCircleFill,
          label: "Resolved (24 h)",
          value: String(summary.resolved_24h),
          delta: `${summary.resolved_7d} in 7 days`,
          deltaColor: summary.resolved_7d > 0 ? "lime" : "neutral",
          tone: "emerald",
          caption: "Last 7 days",
          hint: "Incidents closed in the last 24 hours. The pill counts everything resolved in the last 7 days.",
        },
        {
          icon: RiTimerLine,
          label: "Avg. resolution",
          value: formatDuration(summary.mttr_7d_s),
          delta: summary.mttr_7d_s === null ? "no data yet" : "mean time",
          deltaColor: "neutral",
          tone: "purple",
          caption: "Last 7 days",
          hint: "Mean time from the first failed check to resolution, over incidents resolved in the last 7 days. Shows a dash until one resolves.",
        },
        {
          icon: RiHistoryLine,
          label: "Opened (7 days)",
          value: String(summary.opened_7d),
          delta: "incidents",
          deltaColor: "neutral",
          tone: "sky",
          caption: "New incidents",
          hint: "Incidents that opened in the last 7 days, including ones already resolved.",
        },
      ]
    : [];

  const act = async (
    inc: IncidentRow,
    run: () => Promise<IncidentRow>,
    okTitle: string,
    okDesc: string,
  ) => {
    setBusyId(inc.id);
    try {
      const updated = await run();
      setIncidents((rows) =>
        rows.map((r) => (r.id === updated.id ? updated : r)),
      );
      toast.success(okTitle, { description: okDesc });
      notifySidebar();
      void load(true);
    } catch (e) {
      toast.error("Action failed", {
        description:
          e instanceof ApiError ? e.message : "Please try again.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAcknowledge = (inc: IncidentRow) =>
    void act(
      inc,
      () => incidentsApi.acknowledge(inc.id),
      "Acknowledged",
      `${inc.project_name} stays listed until it recovers.`,
    );

  const handleResolve = (inc: IncidentRow) =>
    void act(
      inc,
      () => incidentsApi.resolve(inc.id),
      "Incident resolved",
      `${inc.project_name} closed after ${formatDuration(inc.duration_s)}.`,
    );

  const handleCheckNow = async (inc: IncidentRow) => {
    setCheckingId(inc.project_id);
    const id = toast(`Checking ${inc.project_name}…`, {
      duration: Infinity,
      description: "A sleeping backend can take up to a minute to wake.",
    });
    try {
      const res = await projectsApi.checkNow(inc.project_id);
      if (!res.ok || !res.check) {
        toast.update(id, {
          title: "Check not run",
          status: "error",
          description: res.detail ?? "No URL to check.",
          duration: 5000,
        });
        return;
      }
      const result = res.check.result;
      toast.update(id, {
        title:
          result === "down"
            ? `${inc.project_name} is still down`
            : result === "slow"
              ? `${inc.project_name} answered — slowly`
              : `${inc.project_name} is back`,
        status: result === "down" ? "error" : "success",
        description:
          result === "down"
            ? "The incident stays open."
            : "The incident resolves on this check.",
        duration: 5000,
      });
      notifySidebar();
      void load(true);
    } catch (e) {
      toast.update(id, {
        title: "Check failed",
        status: "error",
        description:
          e instanceof ApiError ? e.message : "Please try again.",
        duration: 5000,
      });
    } finally {
      setCheckingId(null);
    }
  };

  const subline =
    summary === null
      ? "Loading incident state…"
      : summary.active === 0
        ? "All clear — every monitored project is answering."
        : downNames.length > 0
          ? `${summary.active} active · ${downNames.join(", ")} down`
          : `${summary.active} active · degraded, nothing fully down`;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-display-4-medium text-text-primary">Incidents</h1>
          <p className="text-body-regular text-text-secondary">{subline}</p>
        </div>
        <div className="flex items-center gap-3">
          {updatedAt ? (
            <span className="font-mono text-caption-1-medium text-text-tertiary">
              Updated {formatRelative(new Date(updatedAt).toISOString(), nowMs)}
            </span>
          ) : null}
          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiRefreshLine}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        </div>
      </div>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border-error-default bg-background-tertiary-error p-5">
          <p className="text-body-medium text-text-primary">{error}</p>
          <Button variant="secondary" size="small" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : null}

      {/* Stats */}
      {loading && !summary ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[196px] rounded-2xl" />
          ))}
        </div>
      ) : summary ? (
        <motion.div
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, filter: "blur(4px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          <StatCards variant="footer" stats={stats} />
        </motion.div>
      ) : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          aria-label="Incident status filter"
          selectedKeys={[filter]}
          onSelectionChange={(keys) => {
            const next = [...(keys as Set<string>)][0] as Filter | undefined;
            if (next) setFilter(next);
          }}
        >
          {FILTERS.map(({ id, label }) => (
            <SegmentedControlItem key={id} id={id}>
              <span className="inline-flex items-center gap-1.5">
                {label}
                <span className="inline-flex min-w-5 items-center justify-center rounded-sm bg-badge-neutral-background px-1 py-px text-caption-1-medium text-text-secondary">
                  {id === "all"
                    ? incidents.length
                    : id === "active"
                      ? active.length
                      : resolved.length}
                </span>
              </span>
            </SegmentedControlItem>
          ))}
        </SegmentedControl>

        {projectsPresent.length > 1 ? (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by project">
            <button
              type="button"
              onClick={() => setProjectFilter(null)}
              className={cx(
                "rounded-full px-3 py-1.5 text-body-medium transition-colors duration-150 ease focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none",
                projectFilter === null
                  ? "bg-accent-500 text-white"
                  : "bg-background-secondary-default text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
              )}
            >
              All projects
            </button>
            {projectsPresent.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setProjectFilter(p.id)}
                className={cx(
                  "rounded-full px-3 py-1.5 text-body-medium transition-colors duration-150 ease focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none",
                  projectFilter === p.id
                    ? "bg-accent-500 text-white"
                    : "bg-background-secondary-default text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
                )}
              >
                {p.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Active alerts */}
      {filter !== "resolved" ? (
        <section aria-label="Active alerts" className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-title-3-semibold text-text-primary">
              Active alerts
            </h2>
            {visibleActive.length > 0 ? (
              <span className="relative flex size-2" aria-hidden="true">
                <span
                  className={cx(
                    "absolute inline-flex size-full rounded-full bg-text-error-primary opacity-60",
                    !reduceMotion && "animate-ping",
                  )}
                />
                <span className="relative inline-flex size-2 rounded-full bg-text-error-primary" />
              </span>
            ) : null}
            <Chip variant="caption" color={visibleActive.length > 0 ? "rose" : "lime"}>
              {visibleActive.length}
            </Chip>
          </div>

          {loading && incidents.length === 0 ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-36 rounded-3xl" />
              <Skeleton className="h-36 rounded-3xl" />
            </div>
          ) : visibleActive.length === 0 ? (
            <motion.div
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.99, filter: "blur(4px)" }}
              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col items-center justify-center gap-2 rounded-3xl border border-border-button-default bg-background-primary-default px-6 py-12 text-center"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-notification-success-background text-notification-success-foreground">
                <RiCheckboxCircleFill className="size-6" aria-hidden />
              </span>
              <p className="text-title-3-medium text-text-primary">All clear</p>
              <p className="max-w-md text-body-regular text-text-secondary">
                Every monitored project is answering. An incident opens here
                the moment a project fails two checks in a row — or answers
                slowly three times in a row.
              </p>
            </motion.div>
          ) : (
            <IncidentFeed
              incidents={visibleActive}
              nowMs={nowMs}
              busyId={busyId}
              checkingId={checkingId}
              onAcknowledge={handleAcknowledge}
              onResolve={handleResolve}
              onCheckNow={(inc) => void handleCheckNow(inc)}
            />
          )}
        </section>
      ) : null}

      {/* History */}
      {filter !== "active" ? (
        <section aria-label="Incident history" className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-title-3-semibold text-text-primary">History</h2>
            <Chip variant="caption" color="soft">
              {visibleResolved.length}
            </Chip>
          </div>
          <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-3">
            {loading && incidents.length === 0 ? (
              <div className="flex flex-col gap-2 p-2">
                <Skeleton className="h-10 rounded-xl" />
                <Skeleton className="h-10 rounded-xl" />
                <Skeleton className="h-10 rounded-xl" />
              </div>
            ) : (
              <IncidentHistoryTable incidents={visibleResolved} nowMs={nowMs} />
            )}
          </div>
          <p className="px-1 text-caption-1-medium text-text-tertiary">
            Incidents open after 2 failed checks (or 3 slow ones) and close
            on recovery. Durations are measured from the first failed check.
          </p>
        </section>
      ) : null}
    </div>
  );
}
