/* Project detail (Batch 6) — one project's whole story on one page.
 *
 * Header: live status, response now, uptime 24h/7d/30d, last
 * checked, Check-now. Then: quick links, response-time graph
 * (lazy chart), 90-day uptime strip, last deploys, last commits,
 * incident history, integrations (sync controls), config.
 * Every number is real poller/provider data; unconfigured pieces
 * say so plainly instead of rendering placeholders.
 */
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  RiArrowRightUpLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiGitCommitLine,
  RiLoader4Line,
  RiRefreshLine,
} from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { toast } from "@/components/base/toast/toast";
import { cx } from "@/utils/cx.ts";
import {
  ApiError,
  incidentsApi,
  projectsApi,
  type CommitListOut,
  type DeployListOut,
  type IncidentRow,
  type Project,
  type ProjectStatus,
  type ProjectUptime,
  type UptimeDay,
} from "../lib/client.ts";
import {
  INCIDENT_KIND,
  INCIDENT_STATUS_LABEL,
  displayStatus,
  formatDuration,
  formatRelative,
  formatResponseMs,
  formatUptime,
} from "../lib/status.ts";
import { ErrorBox, buttonPrimary, buttonSecondary } from "../components/ui.tsx";
import UptimeStrip from "../components/UptimeStrip.tsx";
import IntegrationsPanel from "../components/integrations/IntegrationsPanel.tsx";

const ResponseChart = lazy(
  () => import("../components/detail/ResponseChart.tsx"),
);

function Section({
  title,
  subtitle,
  action,
  children,
  delay = 0,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  delay?: number;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.section
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-3xl border border-border-button-default bg-background-primary-default p-5"
    >
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <div>
          <h2 className="text-title-3-medium text-text-primary">{title}</h2>
          {subtitle ? (
            <p className="mt-0.5 text-body-regular text-text-secondary">
              {subtitle}
            </p>
          ) : null}
        </div>
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>
      {children}
    </motion.section>
  );
}

function EmptyNote({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl bg-background-secondary-default px-4 py-5 text-center">
      <p className="text-body-medium text-text-primary">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-body-regular text-text-secondary">
        {body}
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-separator-border py-3 last:border-0 sm:grid-cols-3">
      <dt className="text-body-regular text-text-secondary">{label}</dt>
      <dd className="text-body-regular text-text-primary sm:col-span-2">
        {children}
      </dd>
    </div>
  );
}

function UrlValue({ url }: { url: string | null }) {
  if (!url) return <>—</>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="break-all text-accent-300 transition-colors duration-150 ease hover:text-accent-200"
    >
      {url}
    </a>
  );
}

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [project, setProject] = useState<Project | null>(null);
  const [status, setStatus] = useState<ProjectStatus | null>(null);
  const [uptime7, setUptime7] = useState<ProjectUptime | null>(null);
  const [uptime30, setUptime30] = useState<ProjectUptime | null>(null);
  const [days, setDays] = useState<UptimeDay[]>([]);
  const [deploys, setDeploys] = useState<DeployListOut | null>(null);
  const [commits, setCommits] = useState<CommitListOut | null>(null);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [chartKey, setChartKey] = useState(0);
  const nowMs = Date.now();

  const loadDetail = useCallback(async (projectId: number) => {
    const results = await Promise.allSettled([
      projectsApi.status(projectId),
      projectsApi.uptime(projectId, 168),
      projectsApi.uptime(projectId, 720),
      projectsApi.uptimeDays(projectId, 90),
      projectsApi.deploys(projectId, 10),
      projectsApi.commits(projectId, 5),
      incidentsApi.list("all", 20, projectId),
    ]);
    const [st, u7, u30, ud, dep, com, inc] = results;
    if (st.status === "fulfilled") setStatus(st.value);
    if (u7.status === "fulfilled") setUptime7(u7.value);
    if (u30.status === "fulfilled") setUptime30(u30.value);
    if (ud.status === "fulfilled") setDays(ud.value);
    if (dep.status === "fulfilled") setDeploys(dep.value);
    if (com.status === "fulfilled") setCommits(com.value);
    if (inc.status === "fulfilled") setIncidents(inc.value.incidents);
  }, []);

  useEffect(() => {
    if (!id) return;
    const projectId = Number(id);
    projectsApi
      .get(projectId)
      .then(async (p) => {
        setProject(p);
        await loadDetail(projectId);
      })
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Could not load project"),
      )
      .finally(() => setLoading(false));
  }, [id, loadDetail]);

  const toggleArchive = async () => {
    if (!project) return;
    setBusy(true);
    try {
      const saved = project.archived
        ? await projectsApi.unarchive(project.id)
        : await projectsApi.archive(project.id);
      setProject(saved);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update project");
    } finally {
      setBusy(false);
    }
  };

  const checkNow = async () => {
    if (!project) return;
    setChecking(true);
    const toastId = toast("Checking now…", { duration: Infinity });
    try {
      const out = await projectsApi.checkNow(project.id);
      if (out.ok && out.check) {
        toast.update(toastId, {
          title: `Check complete — ${out.check.result}`,
          status: out.check.result === "down" ? "error" : "success",
          description: `Responded in ${formatResponseMs(out.check.response_ms)}`,
          duration: 5000,
        });
      } else {
        toast.update(toastId, {
          title: "Nothing to check",
          status: "error",
          description: out.detail ?? "This project is not monitored.",
          duration: 5000,
        });
      }
      await loadDetail(project.id);
      setChartKey((k) => k + 1);
    } catch (err) {
      toast.update(toastId, {
        title: "Check failed",
        status: "error",
        description: err instanceof ApiError ? err.message : "Please try again.",
        duration: 5000,
      });
    } finally {
      setChecking(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-4" aria-label="Loading project">
        <Skeleton className="h-28 rounded-3xl" />
        <Skeleton className="h-80 rounded-3xl" />
        <Skeleton className="h-48 rounded-3xl" />
      </div>
    );
  }
  if (error || !project) {
    return (
      <div>
        <ErrorBox message={error ?? "Project not found"} />
        <Link to="/" className="mt-4 inline-block text-sm text-accent-text hover:underline">
          Back to overview
        </Link>
      </div>
    );
  }

  const ds = status ? displayStatus(status) : null;
  const latest = status?.latest_check ?? null;
  // Batch 7: an agent-monitored local project has real checks —
  // it is monitored, just by the laptop agent instead of the
  // poller.
  const local = status?.local ?? null;
  const agentMonitored = Boolean(local);
  const monitored =
    agentMonitored ||
    (!project.local_only && (project.live_url || project.health_url));
  const quickLinks = [
    { label: "Live site", url: project.live_url },
    { label: "Repository", url: project.repo_url },
    { label: "Host dashboard", url: project.host_dashboard_url },
    { label: "Logs", url: project.logs_url },
    { label: "DB console", url: project.db_console_url },
  ].filter((l): l is { label: string; url: string } => Boolean(l.url));

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="flex flex-col gap-4"
    >
      {/* Header */}
      <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-title-1-semibold text-text-primary">
                {project.name}
              </h1>
              {ds ? (
                <span
                  className={cx(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption-1-medium",
                    ds.badge,
                  )}
                >
                  <span className={cx("size-2 rounded-full", ds.dot)} aria-hidden="true" />
                  {ds.label}
                </span>
              ) : null}
              {project.archived ? (
                <Chip variant="caption" color="soft">Archived</Chip>
              ) : null}
            </div>
            <p className="mt-1 max-w-xl text-body-regular text-text-secondary">
              {project.description || "No description yet."}
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {agentMonitored && local ? (
              <span
                className={cx(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-caption-1-medium",
                  local.agent_stale
                    ? "bg-background-secondary-default text-text-tertiary"
                    : "bg-emerald-950 text-emerald-300",
                )}
                title={`Agent reports ${local.target} about every 60 s`}
              >
                <span
                  className={cx(
                    "size-2 rounded-full",
                    local.agent_stale ? "bg-slate-500" : "bg-emerald-400",
                  )}
                  aria-hidden="true"
                />
                {local.agent_stale
                  ? `Laptop off · agent seen ${formatRelative(local.agent_last_seen_at, nowMs)}`
                  : `Local agent · seen ${formatRelative(local.agent_last_seen_at, nowMs)}`}
              </span>
            ) : monitored ? (
              <button
                type="button"
                onClick={() => void checkNow()}
                disabled={checking}
                className={buttonPrimary}
              >
                <span className="inline-flex items-center gap-1.5">
                  <RiRefreshLine
                    className={cx("size-4", checking && "animate-spin")}
                    aria-hidden
                  />
                  {checking ? "Checking…" : "Check now"}
                </span>
              </button>
            ) : null}
            <Link to={`/projects/${project.id}/edit`} className={buttonSecondary}>
              Edit
            </Link>
            <button
              type="button"
              onClick={() => void toggleArchive()}
              disabled={busy}
              className={buttonSecondary}
            >
              {project.archived ? "Unarchive" : "Archive"}
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-separator-border pt-4 lg:grid-cols-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-caption-1-medium tracking-wide text-text-tertiary uppercase">
              Response now
            </span>
            <span className="font-mono text-title-3-medium text-text-primary">
              {latest ? formatResponseMs(latest.response_ms) : "—"}
            </span>
            <span className="text-caption-1-medium text-text-tertiary">
              {latest
                ? `${latest.result}${latest.status_code ? ` · HTTP ${latest.status_code}` : ""}`
                : agentMonitored
                  ? "Waiting for the first agent report"
                  : project.local_only
                    ? "Local only — not polled"
                    : "No checks yet"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-caption-1-medium tracking-wide text-text-tertiary uppercase">
              Last checked
            </span>
            <span className="text-title-3-medium text-text-primary">
              {latest ? formatRelative(latest.checked_at, nowMs) : "Never"}
            </span>
            <span className="text-caption-1-medium text-text-tertiary">
              {agentMonitored
                ? "Via local agent · about every 60 s"
                : monitored
                  ? `Every ${project.check_interval_minutes} min`
                  : "Not monitored"}
            </span>
          </div>
          <div className="col-span-2 flex flex-col gap-0.5">
            <span className="text-caption-1-medium tracking-wide text-text-tertiary uppercase">
              Uptime
            </span>
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              {(
                [
                  ["24h", status?.uptime_24h],
                  ["7d", uptime7],
                  ["30d", uptime30],
                ] as const
              ).map(([label, u]) => (
                <span key={label} className="inline-flex items-baseline gap-1.5">
                  <span className="text-caption-1-medium text-text-tertiary">
                    {label}
                  </span>
                  <span className="font-mono text-title-3-medium text-text-primary">
                    {formatUptime(u?.uptime_pct ?? null)}
                  </span>
                </span>
              ))}
            </div>
            <span className="text-caption-1-medium text-text-tertiary">
              From real check rows — blank means no checks in that window
            </span>
          </div>
        </div>

        {quickLinks.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-separator-border pt-4">
            {quickLinks.map((l) => (
              <a
                key={l.label}
                href={l.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-background-secondary-default px-3.5 py-1.5 text-body-medium text-text-primary transition-all duration-150 ease hover:-translate-y-px hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none"
              >
                {l.label}
                <RiArrowRightUpLine className="size-4 text-text-tertiary" aria-hidden />
              </a>
            ))}
          </div>
        ) : null}
      </div>

      {/* Response time */}
      <Section
        title="Response time"
        subtitle={
          agentMonitored
            ? "Every probe the local agent recorded — gaps are hours with no measurement (laptop off), never drawn as zero."
            : "Every probe the poller recorded — gaps are hours with no measurement, never drawn as zero."
        }
        delay={0.05}
      >
        {project.local_only && !agentMonitored ? (
          <EmptyNote
            title="Local only"
            body="This project runs on your laptop and is not polled by DevAtlas, so there is no response history to graph."
          />
        ) : !monitored ? (
          <EmptyNote
            title="Not monitored"
            body="This project has no live or health URL, so the poller never probes it. Add a URL in Edit to start collecting response times."
          />
        ) : (
          <Suspense
            fallback={
              <div className="flex h-[260px] items-center justify-center rounded-2xl bg-background-secondary-default text-body-regular text-text-tertiary">
                Loading chart…
              </div>
            }
          >
            <ResponseChart projectId={project.id} refreshKey={chartKey} />
          </Suspense>
        )}
        {days.length > 0 ? (
          <div className="mt-5 border-t border-separator-border pt-4">
            <UptimeStrip days={days} />
          </div>
        ) : null}
      </Section>

      {/* Deploys + Commits */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Deploys" subtitle="Last 10, from the host sync." delay={0.1}>
          {deploys === null ? (
            <p className="text-body-regular text-text-secondary">
              Could not load deploys.
            </p>
          ) : deploys.deploys.length > 0 ? (
            <ul className="flex flex-col">
              {deploys.deploys.map((d) => (
                <li
                  key={d.id}
                  className="flex items-start gap-3 border-b border-separator-border py-3 last:border-0"
                >
                  {d.status === "live" ? (
                    <RiCheckboxCircleLine className="mt-0.5 size-4.5 shrink-0 text-state-success-text" aria-hidden />
                  ) : d.status === "failed" ? (
                    <RiCloseCircleLine className="mt-0.5 size-4.5 shrink-0 text-notification-error-foreground" aria-hidden />
                  ) : (
                    <RiLoader4Line className="mt-0.5 size-4.5 shrink-0 animate-spin text-state-warning-text" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-medium text-text-primary">
                      {d.commit_message ?? "Deploy"}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 text-caption-1-medium text-text-tertiary">
                      {d.commit_sha ? <span className="font-mono">{d.commit_sha}</span> : null}
                      {d.deployed_at ? <span>{formatRelative(d.deployed_at, nowMs)}</span> : null}
                      {d.duration_s !== null ? <span>took {formatDuration(d.duration_s)}</span> : null}
                      {d.status === "failed" && d.logs_url ? (
                        <a
                          href={d.logs_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-accent-300 hover:text-accent-200"
                        >
                          View logs
                          <RiArrowRightUpLine className="size-3.5" aria-hidden />
                        </a>
                      ) : null}
                    </p>
                  </div>
                  <Chip
                    variant="caption"
                    color={d.status === "live" ? "lime" : d.status === "failed" ? "rose" : "yellow"}
                  >
                    {d.status === "live" ? "Live" : d.status === "failed" ? "Failed" : "Building"}
                  </Chip>
                </li>
              ))}
            </ul>
          ) : !deploys.render.key_configured ? (
            <EmptyNote
              title="Render not configured"
              body="Deploy history appears once RENDER_API_KEY is set in the backend .env and this project's service ID is saved — both steps live in Integrations below."
            />
          ) : !deploys.render.service_id ? (
            <EmptyNote
              title="No Render service linked"
              body="Add this project's Render service ID in Integrations below, then sync to pull its deploys."
            />
          ) : (
            <EmptyNote
              title="No deploys synced yet"
              body="The service is linked but no deploys have been pulled yet. Use Sync now in Integrations below."
            />
          )}
          <p className="mt-3 text-caption-1-medium text-text-tertiary">
            Render only for now — Vercel deploys aren't connected yet.
          </p>
        </Section>

        <Section
          title="Commits"
          subtitle="Latest pushes on the default branch."
          delay={0.15}
          action={
            commits?.configured ? (
              <span className="flex gap-1.5">
                {commits.open_issues !== null ? (
                  <Chip variant="caption" color="soft">
                    {commits.open_issues} open issues
                  </Chip>
                ) : null}
                {commits.open_prs !== null && commits.open_prs !== undefined ? (
                  <Chip variant="caption" color="soft">
                    {commits.open_prs} open PRs
                  </Chip>
                ) : null}
              </span>
            ) : undefined
          }
        >
          {commits === null ? (
            <p className="text-body-regular text-text-secondary">
              Could not load commits.
            </p>
          ) : !commits.configured ? (
            <EmptyNote
              title="No GitHub repo linked"
              body="Add a repository URL in Edit and DevAtlas will show the latest commits here after the first sync."
            />
          ) : commits.commits.length === 0 ? (
            <EmptyNote
              title="Not synced yet"
              body="The repo is linked but no snapshot has been pulled. Use Sync now in Integrations below."
            />
          ) : (
            <ul className="flex flex-col">
              {commits.commits.map((c) => (
                <li
                  key={c.sha}
                  className="flex items-start gap-3 border-b border-separator-border py-3 last:border-0"
                >
                  <RiGitCommitLine className="mt-0.5 size-4.5 shrink-0 text-accent-300" aria-hidden />
                  <div className="min-w-0 flex-1">
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block truncate text-body-medium text-text-primary transition-colors duration-150 ease hover:text-accent-200"
                      >
                        {c.message}
                      </a>
                    ) : (
                      <p className="truncate text-body-medium text-text-primary">
                        {c.message}
                      </p>
                    )}
                    <p className="flex flex-wrap items-center gap-x-2 text-caption-1-medium text-text-tertiary">
                      <span className="font-mono">{c.sha}</span>
                      {c.author ? <span>{c.author}</span> : null}
                      {c.date ? <span>{formatRelative(c.date, nowMs)}</span> : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {commits?.last_synced_at ? (
            <p className="mt-3 text-caption-1-medium text-text-tertiary">
              Last synced {formatRelative(commits.last_synced_at, nowMs)}
              {commits.repo ? (
                <>
                  {" · "}
                  <a
                    href={commits.html_url ?? `https://github.com/${commits.repo}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent-300 hover:text-accent-200"
                  >
                    {commits.repo}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
        </Section>
      </div>

      {/* Incident history */}
      <Section
        title="Incident history"
        subtitle="Down and slow periods the status engine recorded for this project."
        delay={0.2}
        action={
          <Link
            to={`/incidents?project=${project.id}`}
            className="inline-flex items-center gap-1 text-body-medium text-accent-300 transition-colors duration-150 ease hover:text-accent-200"
          >
            Open in Incidents
            <RiArrowRightUpLine className="size-4" aria-hidden />
          </Link>
        }
      >
        {incidents.length === 0 ? (
          <EmptyNote
            title="No incidents recorded"
            body="Two consecutive failed checks open a down incident; three slow ones open a slow incident. None have fired for this project."
          />
        ) : (
          <ul className="flex flex-col">
            {incidents.map((inc) => (
              <li
                key={inc.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-separator-border py-3 last:border-0"
              >
                <Chip variant="caption" color={INCIDENT_KIND[inc.kind].chip}>
                  {INCIDENT_KIND[inc.kind].label}
                </Chip>
                <span className="text-body-medium text-text-primary">
                  {INCIDENT_STATUS_LABEL[inc.status]}
                  {inc.resolution === "manual" ? " (manual)" : ""}
                </span>
                <span className="text-caption-1-medium text-text-tertiary">
                  started {formatRelative(inc.started_at, nowMs)}
                </span>
                <span className="ml-auto font-mono text-caption-1-medium text-text-secondary">
                  {formatDuration(inc.duration_s)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* Integrations */}
      <div>
        <h2 className="mb-1 text-title-3-medium text-text-primary">Integrations</h2>
        <p className="mb-4 text-body-regular text-text-secondary">
          Read-only connections. Sync pulls fresh state into the sections
          above; nothing here can change the project itself.
        </p>
        <IntegrationsPanel
          project={project}
          onSynced={() => {
            void loadDetail(project.id);
            setChartKey((k) => k + 1);
          }}
        />
      </div>

      {/* Config */}
      <Section title="Configuration" delay={0.25}>
        <dl>
          <Row label="Type">{project.type}</Row>
          <Row label="Host">{project.host ?? "—"}</Row>
          <Row label="Tier">
            <span className="capitalize">{project.tier}</span>
          </Row>
          <Row label="Check every">{project.check_interval_minutes} minutes</Row>
          <Row label="Live URL">
            <UrlValue url={project.live_url} />
          </Row>
          <Row label="Health URL">
            <UrlValue url={project.health_url} />
          </Row>
          <Row label="Repository">
            <UrlValue url={project.repo_url} />
          </Row>
          <Row label="Host dashboard">
            <UrlValue url={project.host_dashboard_url} />
          </Row>
          <Row label="Logs">
            <UrlValue url={project.logs_url} />
          </Row>
          <Row label="DB console">
            <UrlValue url={project.db_console_url} />
          </Row>
          <Row label="Verification">
            {project.verified
              ? "Verified — the URL was confirmed live."
              : (project.verified_note ?? "Not verified yet — the URL has not been confirmed live.")}
          </Row>
          <Row label="Monitoring">
            {agentMonitored && local
              ? `Local agent "${local.agent_name}" probes ${local.target} about every 60 s.${local.agent_stale ? " Agent is silent right now — laptop off." : ""}`
              : project.local_only
                ? "Local only — runs on your laptop, not polled by DevAtlas."
                : monitored
                  ? `Polled every ${project.check_interval_minutes} minutes.`
                  : "No live URL — not monitored."}
          </Row>
          <Row label="Added">
            {project.created_at
              ? new Date(project.created_at).toLocaleString()
              : "—"}
          </Row>
        </dl>
      </Section>

      <button
        type="button"
        onClick={() => navigate("/")}
        className={`w-fit ${buttonPrimary}`}
      >
        Back to overview
      </button>
    </motion.div>
  );
}
