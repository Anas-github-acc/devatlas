/* Activity (Batch 6) — the merged "what changed" timeline.
 *
 * One stream across every project: incident lifecycle, deploys,
 * commits, and per-check status transitions, newest first,
 * grouped by day, cursor-paginated. Every row is a real recorded
 * event (app.activity) — the page invents nothing, and an empty
 * filter says so plainly.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  RiAlertLine,
  RiArrowDownLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiGitCommitLine,
  RiPulseLine,
  RiRocketLine,
} from "@remixicon/react";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { cx } from "@/utils/cx.ts";
import {
  ApiError,
  activityApi,
  type ActivityEventRow,
  type ActivityFilter,
  type ActivityKind,
} from "../lib/client.ts";
import { formatRelative } from "../lib/status.ts";
import { ErrorBox } from "../components/ui.tsx";

const FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "deploys", label: "Deploys" },
  { id: "incidents", label: "Incidents" },
  { id: "commits", label: "Commits" },
  { id: "status", label: "Status" },
];

const KIND_META: Record<
  ActivityKind,
  { icon: typeof RiRocketLine; disc: string }
> = {
  incident_opened: {
    icon: RiAlertLine,
    disc: "bg-notification-error-background text-notification-error-foreground",
  },
  incident_escalated: {
    icon: RiAlertLine,
    disc: "bg-notification-error-background text-notification-error-foreground",
  },
  incident_resolved: {
    icon: RiCheckboxCircleLine,
    disc: "bg-state-success-base text-state-success-text",
  },
  deploy_live: {
    icon: RiRocketLine,
    disc: "bg-state-success-base text-state-success-text",
  },
  deploy_failed: {
    icon: RiCloseCircleLine,
    disc: "bg-notification-error-background text-notification-error-foreground",
  },
  commit: {
    icon: RiGitCommitLine,
    disc: "bg-background-secondary-default text-accent-300",
  },
  status_down: {
    icon: RiPulseLine,
    disc: "bg-notification-error-background text-notification-error-foreground",
  },
  status_slow: {
    icon: RiPulseLine,
    disc: "bg-state-warning-base text-state-warning-text",
  },
  status_recovered: {
    icon: RiPulseLine,
    disc: "bg-state-success-base text-state-success-text",
  },
};

function dayLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  const startOf = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  }).format(d);
}

function clockTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export default function Activity() {
  const reduceMotion = useReducedMotion();
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [events, setEvents] = useState<ActivityEventRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nowMs = Date.now();

  const load = useCallback(async (kind: ActivityFilter) => {
    setLoading(true);
    try {
      const out = await activityApi.list(kind, 50);
      setEvents(out.events);
      setNextCursor(out.next_cursor);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load activity");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const out = await activityApi.list(filter, 50, nextCursor);
      setEvents((prev) => [...prev, ...out.events]);
      setNextCursor(out.next_cursor);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load more activity");
    } finally {
      setLoadingMore(false);
    }
  };

  const grouped = useMemo(() => {
    const now = new Date(nowMs);
    const groups: { label: string; rows: ActivityEventRow[] }[] = [];
    for (const ev of events) {
      const label = dayLabel(ev.occurred_at, now);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.rows.push(ev);
      else groups.push({ label, rows: [ev] });
    }
    return groups;
  }, [events, nowMs]);

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="mb-6">
        <h1 className="text-title-1-semibold text-text-primary">Activity</h1>
        <p className="mt-1 text-body-regular text-text-secondary">
          What changed across your projects — incidents, deploys, commits
          and status flips, newest first.
        </p>
      </div>

      <div
        className="mb-6 flex flex-wrap gap-1.5"
        role="group"
        aria-label="Filter activity by kind"
      >
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={cx(
              "rounded-full px-3.5 py-1.5 text-body-medium transition-colors duration-150 ease focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none",
              filter === f.id
                ? "bg-accent-500 text-white"
                : "bg-background-secondary-default text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorBox message={error} />
          <button
            type="button"
            onClick={() => void load(filter)}
            className="rounded-full bg-background-secondary-default px-4 py-1.5 text-body-medium text-text-primary transition-colors duration-150 ease hover:bg-background-secondary-hover"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="flex flex-col gap-3" aria-label="Loading activity">
          <Skeleton className="h-16 rounded-3xl" />
          <Skeleton className="h-16 rounded-3xl" />
          <Skeleton className="h-16 rounded-3xl" />
          <Skeleton className="h-16 rounded-3xl" />
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-3xl border border-border-button-default bg-background-primary-default px-5 py-10 text-center">
          <p className="text-body-medium text-text-primary">
            No {filter === "all" ? "activity" : filter} yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-body-regular text-text-secondary">
            Events land here as they happen — a check flips, an incident
            opens, a deploy lands, a commit syncs. Nothing is backfilled
            with guesses.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-8">
            {grouped.map((group) => (
              <section key={group.label} aria-label={group.label}>
                <h2 className="mb-3 text-caption-1-medium font-semibold tracking-[0.08em] text-text-tertiary uppercase">
                  {group.label}
                </h2>
                <div className="relative ml-5 border-l border-separator-border pl-6">
                  <ol className="flex flex-col">
                    {group.rows.map((ev, i) => {
                      const meta = KIND_META[ev.kind];
                      const Icon = meta.icon;
                      return (
                        <motion.li
                          key={ev.id}
                          initial={
                            reduceMotion ? { opacity: 0 } : { opacity: 0, x: -6 }
                          }
                          animate={{ opacity: 1, x: 0 }}
                          transition={{
                            duration: 0.22,
                            delay: Math.min(i, 8) * 0.03,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className="relative pb-5 last:pb-1"
                        >
                          <span
                            className={cx(
                              "absolute top-0.5 -left-[37px] flex size-6 items-center justify-center rounded-full ring-4 ring-background-primary-default",
                              meta.disc,
                            )}
                            aria-hidden="true"
                          >
                            <Icon className="size-3.5" />
                          </span>
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                            <Link
                              to={`/projects/${ev.project_id}`}
                              className="text-body-medium text-text-primary transition-colors duration-150 ease hover:text-accent-200"
                            >
                              {ev.title}
                            </Link>
                            <span
                              className="text-caption-1-medium text-text-tertiary"
                              title={new Date(ev.occurred_at).toLocaleString()}
                            >
                              {clockTime(ev.occurred_at)} ·{" "}
                              {formatRelative(ev.occurred_at, nowMs)}
                            </span>
                          </div>
                          {ev.detail ? (
                            <p className="mt-0.5 text-body-regular text-text-secondary">
                              {ev.detail}
                            </p>
                          ) : null}
                        </motion.li>
                      );
                    })}
                  </ol>
                </div>
              </section>
            ))}
          </div>

          {nextCursor ? (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="inline-flex items-center gap-1.5 rounded-full bg-background-secondary-default px-5 py-2 text-body-medium text-text-primary transition-all duration-150 ease hover:-translate-y-px hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none disabled:opacity-60"
              >
                <RiArrowDownLine className="size-4" aria-hidden />
                {loadingMore ? "Loading…" : "Load earlier activity"}
              </button>
            </div>
          ) : (
            <p className="mt-8 text-center text-caption-1-medium text-text-tertiary">
              That's everything recorded so far.
            </p>
          )}
        </>
      )}
    </motion.div>
  );
}
