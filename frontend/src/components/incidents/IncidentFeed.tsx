/* Active incident cards — BoardUI NotificationCenter's card language
 * (status icon disc, title + timestamp row, action buttons) adapted
 * to a full page surface: severity edge, live duration clock, and
 * the four actions that matter during an outage. Motion follows
 * BoardUI's recipes: entrances fade + scale + small blur, exits
 * faster, reduced-motion guarded. */
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  RiArrowRightUpLine,
  RiCheckboxCircleLine,
  RiErrorWarningFill,
  RiEyeLine,
  RiRefreshLine,
  RiTimerLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { StatusDot } from "@/components/base/badges/status-dot";
import { cx } from "@/utils/cx";
import type { IncidentRow } from "../../lib/client.ts";
import {
  INCIDENT_KIND,
  INCIDENT_STATUS_LABEL,
  formatDurationClock,
  formatRelative,
  liveDurationS,
} from "../../lib/status.ts";

export interface IncidentFeedProps {
  incidents: IncidentRow[];
  nowMs: number;
  busyId: number | null;
  checkingId: number | null;
  onAcknowledge: (inc: IncidentRow) => void;
  onResolve: (inc: IncidentRow) => void;
  onCheckNow: (inc: IncidentRow) => void;
}

function currentResultMeta(result: IncidentRow["project_current_result"]) {
  switch (result) {
    case "up":
      return { dot: "green" as const, label: "answering now" };
    case "slow":
      return { dot: "yellow" as const, label: "slow right now" };
    case "cold-start":
      return { dot: "yellow" as const, label: "waking up" };
    case "down":
      return { dot: null, label: "still down" };
    default:
      return { dot: null, label: "no recent check" };
  }
}

function IncidentCard({
  inc,
  nowMs,
  busy,
  checking,
  onAcknowledge,
  onResolve,
  onCheckNow,
}: {
  inc: IncidentRow;
  nowMs: number;
  busy: boolean;
  checking: boolean;
  onAcknowledge: () => void;
  onResolve: () => void;
  onCheckNow: () => void;
}) {
  const kind = INCIDENT_KIND[inc.kind];
  const Icon = inc.kind === "down" ? RiErrorWarningFill : RiTimerLine;
  const current = currentResultMeta(inc.project_current_result);
  const started = new Date(inc.started_at);
  const startedLabel = started.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <article className="group relative overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default p-5 transition-colors duration-150 ease hover:border-border-button-hover">
      {/* Severity reads at a glance: a solid bar on the edge plus a
          faint wash that fades into the card. Colour stays sparing —
          everything else on the card is slate and indigo. */}
      <span
        className={cx("absolute inset-y-0 left-0 w-[3px]", kind.bar)}
        aria-hidden="true"
      />
      <span
        className={cx(
          "pointer-events-none absolute inset-y-0 left-0 w-28 bg-linear-to-r to-transparent opacity-70",
          kind.wash,
        )}
        aria-hidden="true"
      />
      <div className="relative flex flex-wrap items-start gap-4">
        <span
          className={cx(
            "flex size-11 shrink-0 items-center justify-center rounded-full",
            kind.disc,
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-title-3-medium text-text-primary">
              {inc.project_name}
            </h3>
            <Chip variant="caption" color={kind.chip}>
              {kind.label}
            </Chip>
            <Chip
              variant="caption"
              color={inc.status === "acknowledged" ? "blue" : "soft"}
            >
              {INCIDENT_STATUS_LABEL[inc.status]}
            </Chip>
            {inc.escalated_at ? (
              <Chip variant="caption" color="orange">
                Escalated
              </Chip>
            ) : null}
          </div>

          <p className="text-body-regular text-text-secondary">
            {inc.summary ?? (inc.kind === "down" ? "Project is down" : "Project is slow")}
            {inc.escalated_at
              ? ` · escalated from slow ${formatRelative(inc.escalated_at, nowMs)}`
              : ""}
          </p>

          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption-1-medium text-text-tertiary">
            <span>
              Started {formatRelative(inc.started_at, nowMs)} · {startedLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              {current.dot ? (
                <StatusDot color={current.dot} aria-hidden="true" />
              ) : (
                <span
                  className={cx(
                    "size-2 rounded-full",
                    inc.project_current_result === "down"
                      ? "bg-text-error-primary"
                      : "bg-foreground-icon-quaternary",
                  )}
                  aria-hidden="true"
                />
              )}
              {current.label}
            </span>
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button
              size="small"
              variant="primary"
              leadingIcon={RiCheckboxCircleLine}
              disabled={busy}
              onClick={onResolve}
            >
              Resolve
            </Button>
            {inc.status === "open" ? (
              <Button
                size="small"
                variant="secondary"
                leadingIcon={RiEyeLine}
                disabled={busy}
                onClick={onAcknowledge}
                className="bg-background-secondary-default hover:bg-background-secondary-hover"
              >
                Acknowledge
              </Button>
            ) : null}
            <Button
              size="small"
              variant="ghost"
              leadingIcon={RiRefreshLine}
              disabled={checking}
              onClick={onCheckNow}
            >
              {checking ? "Checking…" : "Check now"}
            </Button>
            <Link
              to={`/projects/${inc.project_id}`}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-body-medium text-accent-300 transition-colors duration-150 ease hover:bg-button-ghost-background hover:text-accent-200 focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none"
            >
              Open project
              <RiArrowRightUpLine className="size-4" aria-hidden />
            </Link>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
          <p className="font-mono text-title-2-medium text-text-primary tabular-nums">
            {formatDurationClock(liveDurationS(inc.started_at, nowMs))}
          </p>
          <p className="text-caption-1-medium tracking-wide text-text-tertiary uppercase">
            ongoing
          </p>
        </div>
      </div>
    </article>
  );
}

export default function IncidentFeed({
  incidents,
  nowMs,
  busyId,
  checkingId,
  onAcknowledge,
  onResolve,
  onCheckNow,
}: IncidentFeedProps) {
  const reduceMotion = useReducedMotion();
  return (
    <div className="flex flex-col gap-3">
      <AnimatePresence initial={false}>
        {incidents.map((inc, i) => (
          <motion.div
            key={inc.id}
            layout={!reduceMotion}
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.985, filter: "blur(4px)", y: 6 }
            }
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)", y: 0 }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.99, filter: "blur(3px)", transition: { duration: 0.16 } }
            }
            transition={{
              duration: 0.24,
              delay: reduceMotion ? 0 : Math.min(i, 6) * 0.05,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            <IncidentCard
              inc={inc}
              nowMs={nowMs}
              busy={busyId === inc.id}
              checking={checkingId === inc.project_id}
              onAcknowledge={() => onAcknowledge(inc)}
              onResolve={() => onResolve(inc)}
              onCheckNow={() => onCheckNow(inc)}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
