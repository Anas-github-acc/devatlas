import { motion, type Variants } from "framer-motion";
import { Link } from "react-router-dom";
import type {
  CheckRow,
  Project,
  ProjectStatus,
  UptimeDay,
} from "../lib/client.ts";
import {
  displayStatus,
  formatRelative,
  formatResponseMs,
  formatUptime,
  isStale,
} from "../lib/status.ts";
import Sparkline, { type SparkTone } from "./Sparkline.tsx";
import UptimeStrip from "./UptimeStrip.tsx";

/* Arc-fan variants — the parent Overview grid drives the stagger;
 * each card enters from a curved arc (rotateY alternates by column)
 * and settles into the grid (FleetFlow reel style). Opacity +
 * transform only, GPU-cheap. The inner .card-tilt div adds the
 * CSS 3D hover tilt. */
export const cardVariants: Variants = {
  hidden: (i: number) => ({
    opacity: 0,
    y: 24,
    rotateX: 6,
    rotateY: i % 2 === 0 ? -3 : 3,
  }),
  show: { opacity: 1, y: 0, rotateX: 0, rotateY: 0 },
};

export function StatusBadge({ project }: { project: Project }) {
  if (project.archived) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2 py-0.5 text-xs text-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
        Archived
      </span>
    );
  }
  if (project.verified) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-900 bg-emerald-950 px-2 py-0.5 text-xs text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Verified
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-900 bg-amber-950 px-2 py-0.5 text-xs text-amber-300">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
      Unverified
    </span>
  );
}

function LiveStatusBadge({ status }: { status: ProjectStatus }) {
  const meta = displayStatus(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ${meta.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

function sparkTone(key: string): SparkTone {
  if (key === "live") return "live";
  if (key === "warning") return "warning";
  if (key === "down") return "down";
  return "muted";
}

export default function ProjectCard({
  status,
  history,
  uptimeDays,
  index,
  onSelect,
}: {
  status: ProjectStatus;
  history?: CheckRow[];
  uptimeDays?: UptimeDay[];
  index?: number;
  onSelect: (status: ProjectStatus) => void;
}) {
  const project = status.project;
  const latest = status.latest_check;
  const stale = isStale(status);
  const live = displayStatus(status);
  const isDown = live.key === "down";

  const openModal = () => onSelect(status);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openModal();
    }
  };

  return (
    <motion.article
      variants={cardVariants}
      custom={index ?? 0}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className={`cursor-pointer rounded-xl ${
        isDown ? "glass-down" : "glass"
      }`}
      onClick={openModal}
      onKeyDown={onKeyDown}
      tabIndex={0}
      role="button"
      aria-label={`${project.name} quick view`}
    >
      <div className="card-tilt flex h-full flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <Link
            to={`/projects/${project.id}`}
            onClick={(e) => e.stopPropagation()}
            className="text-[15px] font-semibold tracking-[-0.01em] text-ink hover:text-accent-bright"
          >
            {project.name}
          </Link>
          {/* Round 5: ONE status badge per card. The "Verified"
              badge lived here as a second badge — it now lives
              only on the detail page (StatusBadge is still
              exported for ProjectDetail / ProjectModal). */}
          <LiveStatusBadge status={status} />
        </div>
        {project.description ? (
          <p className="line-clamp-2 text-sm leading-relaxed text-body">
            {project.description}
          </p>
        ) : null}
        <Sparkline checks={history ?? []} tone={sparkTone(live.key)} />
        {/* 90-day uptime strip (round 4) — real days only; a missing
            strip is the honest "No uptime history yet", never fake. */}
        <UptimeStrip days={uptimeDays ?? []} />
        <dl className="mt-auto grid grid-cols-3 gap-x-2 gap-y-1">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Response
            </dt>
            <dd className="mt-0.5 font-mono text-[13px] font-medium text-ink">
              {formatResponseMs(latest?.response_ms ?? null)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Uptime 24h
            </dt>
            <dd className="mt-0.5 font-mono text-[13px] font-medium text-ink">
              {formatUptime(status.uptime_24h.uptime_pct)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Last checked
            </dt>
            <dd className="mt-0.5 font-mono text-[13px] font-medium text-ink">
              {formatRelative(latest?.checked_at ?? null)}
            </dd>
          </div>
        </dl>
        {/* Round 5: unmonitored projects (local-only / no live
            URL) are not "stale" — they are simply not polled. */}
        {stale &&
        live.key !== "local_only" &&
        live.key !== "no_live_url" &&
        live.key !== "laptop_off" ? (
          <p className="text-xs text-amber-300">
            {latest
              ? `Stale — last checked ${formatRelative(latest.checked_at)}`
              : "Stale — no checks yet"}
          </p>
        ) : null}
        {status.local ? (
          <p className="text-xs text-muted">
            {status.local.agent_stale
              ? `Laptop off — agent last seen ${formatRelative(status.local.agent_last_seen_at)}`
              : `Local agent · seen ${formatRelative(status.local.agent_last_seen_at)} · ${status.local.target}`}
          </p>
        ) : null}
        {latest?.note ? (
          <p className="truncate text-xs text-muted" title={latest.note}>
            {latest.note}
          </p>
        ) : null}
        <div className="flex items-center gap-4 border-t border-white/10 pt-3 text-sm">
          {project.live_url ? (
            <a
              href={project.live_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-accent-bright hover:underline"
            >
              Open site
            </a>
          ) : null}
          {project.repo_url ? (
            <a
              href={project.repo_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-accent-bright hover:underline"
            >
              Repo
            </a>
          ) : null}
          <Link
            to={`/projects/${project.id}`}
            onClick={(e) => e.stopPropagation()}
            className="ml-auto text-muted hover:text-ink"
          >
            Details
          </Link>
        </div>
      </div>
    </motion.article>
  );
}
