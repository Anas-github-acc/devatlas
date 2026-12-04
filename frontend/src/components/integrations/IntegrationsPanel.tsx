/* Integrations panel (Batch 5) — read-only GitHub + Render views.
 *
 * Honesty rules, same as the rest of DevAtlas: a provider that is
 * not configured says so plainly (with the exact next step), a
 * failed sync shows its error, and numbers are real or absent. */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  RiArrowRightUpLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiGitBranchLine,
  RiGitPullRequestLine,
  RiGithubFill,
  RiLoader4Line,
  RiRefreshLine,
  RiRocketLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { toast } from "@/components/base/toast/toast";
import { cx } from "@/utils/cx";
import {
  ApiError,
  integrationsApi,
  type DeployRow,
  type IntegrationsOut,
  type Project,
} from "../../lib/client.ts";
import { formatDuration, formatRelative } from "../../lib/status.ts";

function ProviderShell({
  icon: Icon,
  title,
  statusChip,
  children,
}: {
  icon: React.ComponentType<{
    className?: string;
    "aria-hidden"?: boolean | "true" | "false";
  }>;
  title: string;
  statusChip?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-background-secondary-default text-foreground-icon-primary">
          <Icon className="size-5" aria-hidden />
        </span>
        <h3 className="text-title-3-medium text-text-primary">{title}</h3>
        {statusChip ? <span className="ml-auto">{statusChip}</span> : null}
      </div>
      {children}
    </section>
  );
}

function SyncMeta({ lastSyncedAt, nowMs }: { lastSyncedAt: string | null; nowMs: number }) {
  return (
    <p className="text-caption-1-medium text-text-tertiary">
      {lastSyncedAt
        ? `Last synced ${formatRelative(lastSyncedAt, nowMs)}`
        : "Never synced"}
    </p>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p className="rounded-2xl bg-background-tertiary-error px-3.5 py-2.5 text-body-regular text-notification-error-foreground">
      {message}
    </p>
  );
}

function DeployRowView({ deploy, nowMs }: { deploy: DeployRow; nowMs: number }) {
  const meta =
    deploy.status === "live"
      ? { icon: RiCheckboxCircleLine, chip: "lime" as const, label: "Live" }
      : deploy.status === "failed"
        ? { icon: RiCloseCircleLine, chip: "rose" as const, label: "Failed" }
        : { icon: RiLoader4Line, chip: "yellow" as const, label: "Building" };
  return (
    <li className="flex items-start gap-3 border-b border-separator-border py-3 last:border-0">
      <meta.icon
        className={cx(
          "mt-0.5 size-4.5 shrink-0",
          deploy.status === "live"
            ? "text-state-success-text"
            : deploy.status === "failed"
              ? "text-notification-error-foreground"
              : "text-state-warning-text",
        )}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-body-medium text-text-primary">
          {deploy.commit_message ?? "Deploy"}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 text-caption-1-medium text-text-tertiary">
          {deploy.commit_sha ? (
            <span className="font-mono">{deploy.commit_sha}</span>
          ) : null}
          {deploy.deployed_at ? (
            <span>{formatRelative(deploy.deployed_at, nowMs)}</span>
          ) : null}
          {deploy.duration_s !== null ? (
            <span>took {formatDuration(deploy.duration_s)}</span>
          ) : null}
        </p>
      </div>
      <Chip variant="caption" color={meta.chip}>
        {meta.label}
      </Chip>
    </li>
  );
}

export default function IntegrationsPanel({ project }: { project: Project }) {
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState<IntegrationsOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<"github" | "render" | null>(null);
  const [serviceInput, setServiceInput] = useState("");
  const [savingService, setSavingService] = useState(false);
  const nowMs = Date.now();

  const load = useCallback(async () => {
    try {
      setData(await integrationsApi.get(project.id));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load integrations");
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const sync = async (provider: "github" | "render") => {
    setSyncing(provider);
    const label = provider === "github" ? "GitHub" : "Render";
    const id = toast(`Syncing ${label}…`, { duration: Infinity });
    try {
      const out =
        provider === "github"
          ? await integrationsApi.syncGithub(project.id)
          : await integrationsApi.syncRender(project.id);
      setData(out);
      const status = provider === "github" ? out.github.last_status : out.render.last_status;
      toast.update(id, {
        title:
          status === "ok"
            ? `${label} synced`
            : status === "not_configured"
              ? "Render is not configured yet"
              : `${label} sync needs attention`,
        status: status === "ok" ? "success" : "error",
        description:
          status === "ok"
            ? undefined
            : (provider === "github" ? out.github.last_error : out.render.last_error) ??
              undefined,
        duration: 5000,
      });
    } catch (e) {
      toast.update(id, {
        title: `${label} sync failed`,
        status: "error",
        description: e instanceof ApiError ? e.message : "Please try again.",
        duration: 5000,
      });
    } finally {
      setSyncing(null);
    }
  };

  const saveService = async () => {
    const value = serviceInput.trim();
    if (!value) return;
    setSavingService(true);
    try {
      const out = await integrationsApi.setRenderService(project.id, value);
      setData(out);
      setServiceInput("");
      toast.success("Render service saved", {
        description: "Sync now to pull its deploys.",
      });
    } catch (e) {
      toast.error("Could not save service ID", {
        description: e instanceof ApiError ? e.message : "Please try again.",
      });
    } finally {
      setSavingService(false);
    }
  };

  if (loading) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-3xl" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border-error-default bg-background-tertiary-error p-5">
        <p className="text-body-medium text-text-primary">{error ?? "Integrations unavailable"}</p>
        <Button variant="secondary" size="small" onClick={() => void load()}>
          Retry
        </Button>
      </div>
    );
  }

  const gh = data.github;
  const rd = data.render;
  const commit = gh.data?.last_commit;

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="grid items-start gap-4 lg:grid-cols-2"
    >
      {/* GitHub */}
      <ProviderShell
        icon={RiGithubFill}
        title="GitHub"
        statusChip={
          gh.last_status === "ok" ? (
            <Chip variant="caption" color="lime">Synced</Chip>
          ) : gh.configured ? (
            <Chip variant="caption" color="soft">Not synced</Chip>
          ) : (
            <Chip variant="caption" color="soft">No repo</Chip>
          )
        }
      >
        {!gh.configured ? (
          <div className="flex flex-col gap-2">
            <p className="text-body-regular text-text-secondary">
              No GitHub repository is linked to this project yet.
            </p>
            <Link
              to={`/projects/${project.id}/edit`}
              className="inline-flex w-fit items-center gap-1 text-body-medium text-accent-300 transition-colors duration-150 ease hover:text-accent-200"
            >
              Add a repo URL
              <RiArrowRightUpLine className="size-4" aria-hidden />
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <a
                href={gh.data?.html_url ?? `https://github.com/${gh.repo}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-fit items-center gap-1.5 text-body-medium text-accent-300 transition-colors duration-150 ease hover:text-accent-200"
              >
                {gh.repo}
                <RiArrowRightUpLine className="size-4" aria-hidden />
              </a>
              {gh.data?.default_branch ? (
                <p className="inline-flex items-center gap-1.5 text-caption-1-medium text-text-tertiary">
                  <RiGitBranchLine className="size-3.5" aria-hidden />
                  {gh.data.default_branch}
                  {gh.data.open_prs !== undefined ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <RiGitPullRequestLine className="size-3.5" aria-hidden />
                      {gh.data.open_prs} open PR{gh.data.open_prs === 1 ? "" : "s"}
                    </>
                  ) : null}
                </p>
              ) : null}
            </div>

            {commit ? (
              <div className="rounded-2xl bg-background-secondary-default px-4 py-3">
                <p className="text-caption-1-medium tracking-wide text-text-tertiary uppercase">
                  Last commit
                </p>
                <p className="mt-1 truncate text-body-medium text-text-primary">
                  {commit.message}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption-1-medium text-text-secondary">
                  <span className="font-mono">{commit.sha}</span>
                  {commit.author ? <span>{commit.author}</span> : null}
                  {commit.date ? <span>{formatRelative(commit.date, nowMs)}</span> : null}
                </p>
              </div>
            ) : gh.last_status === "ok" ? (
              <p className="text-body-regular text-text-secondary">
                No commits found on the default branch yet.
              </p>
            ) : null}

            {gh.last_status === "error" && gh.last_error ? (
              <ErrorNote message={gh.last_error} />
            ) : null}
          </>
        )}

        <div className="mt-auto flex items-center justify-between gap-3">
          <SyncMeta lastSyncedAt={gh.last_synced_at} nowMs={nowMs} />
          <Button
            size="small"
            variant="secondary"
            leadingIcon={RiRefreshLine}
            disabled={!gh.configured || syncing !== null}
            onClick={() => void sync("github")}
            className="bg-background-secondary-default hover:bg-background-secondary-hover"
          >
            {syncing === "github" ? "Syncing…" : "Sync now"}
          </Button>
        </div>
      </ProviderShell>

      {/* Render */}
      <ProviderShell
        icon={RiRocketLine}
        title="Render"
        statusChip={
          rd.last_status === "ok" ? (
            <Chip variant="caption" color="lime">Synced</Chip>
          ) : !rd.key_configured ? (
            <Chip variant="caption" color="soft">Not configured</Chip>
          ) : rd.service_id ? (
            <Chip variant="caption" color="soft">Not synced</Chip>
          ) : (
            <Chip variant="caption" color="yellow">Needs service ID</Chip>
          )
        }
      >
        {!rd.key_configured ? (
          <div className="flex flex-col gap-2">
            <p className="text-body-regular text-text-secondary">
              Render sync is off. Add{" "}
              <code className="rounded-md bg-background-secondary-default px-1.5 py-0.5 font-mono text-caption-1-medium text-text-primary">
                RENDER_API_KEY
              </code>{" "}
              to the backend <code className="font-mono text-caption-1-medium">.env</code>,
              restart the backend, then set this project's service ID here.
            </p>
            <p className="text-caption-1-medium text-text-tertiary">
              Create a key at Render → Account Settings → API Keys. It stays
              on your laptop; DevAtlas only reads deploy status.
            </p>
          </div>
        ) : !rd.service_id ? (
          <div className="flex flex-col gap-2.5">
            <p className="text-body-regular text-text-secondary">
              Which Render service runs this project? Paste its ID
              (starts with <span className="font-mono">srv-</span>).
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={serviceInput}
                onChange={(e) => setServiceInput(e.target.value)}
                placeholder="srv-…"
                aria-label="Render service ID"
                className="h-9 min-w-0 flex-1 rounded-lg border border-border-button-default bg-background-secondary-default px-3 font-mono text-body-regular text-text-primary placeholder:text-text-placeholder focus:border-border-button-hover focus:ring-2 focus:ring-border-focus-ring focus:outline-none"
              />
              <Button
                size="small"
                variant="primary"
                disabled={savingService || !serviceInput.trim()}
                onClick={() => void saveService()}
              >
                {savingService ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-caption-1-medium text-text-tertiary">
              Service <span className="font-mono text-text-secondary">{rd.service_id}</span>
            </p>
            {rd.deploys.length > 0 ? (
              <ul className="flex flex-col">
                {rd.deploys.map((d) => (
                  <DeployRowView key={d.id} deploy={d} nowMs={nowMs} />
                ))}
              </ul>
            ) : rd.last_status === "ok" ? (
              <p className="text-body-regular text-text-secondary">
                No deploys returned for this service yet.
              </p>
            ) : null}
            {rd.last_status === "error" && rd.last_error ? (
              <ErrorNote message={rd.last_error} />
            ) : null}
          </>
        )}

        <div className="mt-auto flex items-center justify-between gap-3">
          <SyncMeta lastSyncedAt={rd.last_synced_at} nowMs={nowMs} />
          <Button
            size="small"
            variant="secondary"
            leadingIcon={RiRefreshLine}
            disabled={syncing !== null}
            onClick={() => void sync("render")}
            className="bg-background-secondary-default hover:bg-background-secondary-hover"
          >
            {syncing === "render" ? "Syncing…" : "Sync now"}
          </Button>
        </div>
      </ProviderShell>
    </motion.div>
  );
}
