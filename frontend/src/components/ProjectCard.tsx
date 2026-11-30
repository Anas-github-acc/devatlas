import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import type { Project } from "../lib/client";

const TYPE_LABELS: Record<string, string> = {
  website: "Website",
  api: "API",
  desktop: "Desktop",
  local: "Local",
  service: "Service",
  automation: "Automation",
  other: "Other",
};

/* Stagger variants — the parent Overview grid drives the stagger;
 * each card only fades/slides in (opacity + transform, GPU-cheap).
 * The inner .card-tilt div adds the CSS 3D hover tilt. */
export const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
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

export default function ProjectCard({ project }: { project: Project }) {
  return (
    <motion.article
      variants={cardVariants}
      transition={{ duration: 0.3 }}
      className="rounded-lg border border-line bg-panel"
    >
      <div className="card-tilt flex h-full flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <Link
            to={`/projects/${project.id}`}
            className="text-base font-semibold text-ink hover:text-accent"
          >
            {project.name}
          </Link>
          <StatusBadge project={project} />
        </div>
        {project.description ? (
          <p className="line-clamp-2 text-sm text-muted">
            {project.description}
          </p>
        ) : null}
        <dl className="mt-auto grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Type</dt>
          <dd>{TYPE_LABELS[project.type] ?? project.type}</dd>
          <dt className="text-muted">Host</dt>
          <dd className="truncate">{project.host ?? "—"}</dd>
          <dt className="text-muted">Check every</dt>
          <dd>{project.check_interval_minutes} min</dd>
          <dt className="text-muted">Tier</dt>
          <dd className="capitalize">{project.tier}</dd>
        </dl>
        <div className="flex items-center gap-4 border-t border-line pt-3 text-sm">
          {project.live_url ? (
            <a
              href={project.live_url}
              target="_blank"
              rel="noreferrer"
              className="text-accent hover:underline"
            >
              Open site
            </a>
          ) : null}
          {project.repo_url ? (
            <a
              href={project.repo_url}
              target="_blank"
              rel="noreferrer"
              className="text-accent hover:underline"
            >
              Repo
            </a>
          ) : null}
          <Link
            to={`/projects/${project.id}`}
            className="ml-auto text-muted hover:text-ink"
          >
            Details
          </Link>
        </div>
      </div>
    </motion.article>
  );
}
