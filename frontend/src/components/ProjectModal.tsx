/* Project quick-view modal (Batch 3): blur backdrop + scale from
 * centre (FleetFlow style). Transform/opacity only. Shows the live
 * status, the check note, 24 h uptime, consecutive failures and the
 * last 5 checks from the real Batch 2 endpoints, plus a Check now
 * button. Esc, backdrop click and the X button close it.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  ApiError,
  projectsApi,
  type CheckRow,
  type ProjectStatus,
} from "../lib/client.ts";
import {
  displayStatus,
  formatRelative,
  formatResponseMs,
  formatUptime,
} from "../lib/status.ts";
import { StatusBadge } from "./ProjectCard.tsx";
import { ErrorBox, buttonPrimary, buttonSecondary } from "./ui.tsx";

export default function ProjectModal({
  status,
  onClose,
  onChecked,
}: {
  status: ProjectStatus;
  onClose: () => void;
  onChecked: () => void;
}) {
  const reduce = useReducedMotion();
  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [checksError, setChecksError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<string | null>(null);

  const project = status.project;
  const meta = displayStatus(status);
  const latest = status.latest_check;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    projectsApi
      .checks(project.id, 5)
      .then((rows) => {
        if (!cancelled) setChecks(rows);
      })
      .catch((err) => {
        if (!cancelled)
          setChecksError(
            err instanceof ApiError
              ? err.message
              : "Could not load recent checks",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  const runCheckNow = async () => {
    setChecking(true);
    setCheckError(null);
    setCheckResult(null);
    try {
      const res = await projectsApi.checkNow(project.id);
      if (!res.ok || !res.check) {
        setCheckError(res.detail ?? "This project has no URL to check");
        return;
      }
      setCheckResult(
        `${res.check.result} · ${formatResponseMs(res.check.response_ms)}`,
      );
      setChecks((prev) => [res.check as CheckRow, ...prev].slice(0, 5));
      onChecked();
    } catch (err) {
      setCheckError(
        err instanceof ApiError ? err.message : "Check failed",
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduce ? 0 : 0.2 }}
      role="dialog"
      aria-modal="true"
      aria-label={`${project.name} quick view`}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-navy/70 backdrop-blur-sm"
      />
      <motion.div
        className="relative max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-line bg-raised p-6 shadow-xl"
        initial={reduce ? false : { opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: reduce ? 0 : 0.2 }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-ink">
              {project.name}
            </h2>
            {project.description ? (
              <p className="mt-1 text-sm text-muted">
                {project.description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-md border border-line bg-panel-2 px-2 py-1 text-sm text-muted hover:text-ink"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ${meta.badge}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
          </span>
          {meta.key !== "unverified" ? (
            <StatusBadge project={project} />
          ) : null}
          {status.consecutive_failures > 0 ? (
            <span className="inline-flex items-center rounded-full border border-red-900 bg-red-950 px-2 py-0.5 text-xs text-red-300">
              {status.consecutive_failures} failed in a row
            </span>
          ) : null}
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted">Response</dt>
          <dd>{formatResponseMs(latest?.response_ms ?? null)}</dd>
          <dt className="text-muted">Status code</dt>
          <dd>{latest?.status_code ?? "—"}</dd>
          <dt className="text-muted">Uptime (24 h)</dt>
          <dd>{formatUptime(status.uptime_24h.uptime_pct)}</dd>
          <dt className="text-muted">Last checked</dt>
          <dd>{formatRelative(latest?.checked_at ?? null)}</dd>
        </dl>

        {latest?.note ? (
          <p className="mt-3 rounded-md border border-line bg-panel-2 px-3 py-2 text-sm text-muted">
            {latest.note}
          </p>
        ) : null}

        <div className="mt-5">
          <h3 className="text-sm font-medium text-ink">Recent checks</h3>
          <ErrorBox message={checksError} />
          {checks.length === 0 && !checksError ? (
            <p className="mt-1 text-sm text-muted">No checks yet.</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {checks.map((c) => (
                <li
                  key={c.id}
                  className="flex items-center gap-2 text-sm text-muted"
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      c.result === "up"
                        ? "bg-emerald-400"
                        : c.result === "down"
                          ? "bg-red-400"
                          : c.result === "slow" || c.result === "cold-start"
                            ? "bg-amber-400"
                            : "bg-slate-400"
                    }`}
                  />
                  <span className="capitalize">{c.result}</span>
                  <span>{formatResponseMs(c.response_ms)}</span>
                  <span className="ml-auto">
                    {formatRelative(c.checked_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <ErrorBox message={checkError} />
        {checkResult ? (
          <p className="mt-3 rounded-md border border-emerald-900 bg-emerald-950 px-3 py-2 text-sm text-emerald-300">
            Checked just now: {checkResult}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={runCheckNow}
            disabled={checking}
            className={buttonPrimary}
          >
            {checking ? "Checking…" : "Check now"}
          </button>
          {project.live_url ? (
            <a
              href={project.live_url}
              target="_blank"
              rel="noreferrer"
              className={buttonSecondary}
            >
              Open site
            </a>
          ) : null}
          <Link
            to={`/projects/${project.id}`}
            onClick={onClose}
            className={`ml-auto ${buttonSecondary}`}
          >
            Open full details
          </Link>
        </div>
      </motion.div>
    </motion.div>
  );
}
