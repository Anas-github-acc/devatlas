import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ApiError, projectsApi, type Project } from "../lib/client.ts";
import { StatusBadge } from "../components/ProjectCard.tsx";
import { ErrorBox, buttonPrimary, buttonSecondary } from "../components/ui.tsx";
import IntegrationsPanel from "../components/integrations/IntegrationsPanel.tsx";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-line py-3 last:border-0 sm:grid-cols-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-sm text-ink sm:col-span-2">{children}</dd>
    </div>
  );
}

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    projectsApi
      .get(Number(id))
      .then(setProject)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Could not load project"),
      )
      .finally(() => setLoading(false));
  }, [id]);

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

  if (loading) return <p className="text-sm text-muted">Loading…</p>;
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {project.name}
          </h1>
          <p className="text-sm text-muted">
            {project.description || "No description yet."}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <StatusBadge project={project} />
          <Link to={`/projects/${project.id}/edit`} className={buttonSecondary}>
            Edit
          </Link>
          <button
            type="button"
            onClick={toggleArchive}
            disabled={busy}
            className={buttonSecondary}
          >
            {project.archived ? "Unarchive" : "Archive"}
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-raised px-6">
        <dl>
          <Row label="Type">{project.type}</Row>
          <Row label="Host">{project.host ?? "—"}</Row>
          <Row label="Tier">
            <span className="capitalize">{project.tier}</span>
          </Row>
          <Row label="Check every">{project.check_interval_minutes} minutes</Row>
          <Row label="Live URL">
            {project.live_url ? (
              <a
                href={project.live_url}
                target="_blank"
                rel="noreferrer"
                className="text-accent-text hover:underline"
              >
                {project.live_url}
              </a>
            ) : (
              "—"
            )}
          </Row>
          <Row label="Health URL">
            {project.health_url ? (
              <a
                href={project.health_url}
                target="_blank"
                rel="noreferrer"
                className="text-accent-text hover:underline"
              >
                {project.health_url}
              </a>
            ) : (
              "—"
            )}
          </Row>
          <Row label="Repository">
            {project.repo_url ? (
              <a
                href={project.repo_url}
                target="_blank"
                rel="noreferrer"
                className="text-accent-text hover:underline"
              >
                {project.repo_url}
              </a>
            ) : (
              "—"
            )}
          </Row>
          <Row label="Verification">
            {project.verified
              ? "Verified — the URL was confirmed live."
              : (project.verified_note ?? "Not verified yet — the URL has not been confirmed live.")}
          </Row>
          {/* Round 5: monitoring state lives on the detail page (the
              card carries one badge only). */}
          <Row label="Monitoring">
            {project.local_only
              ? "Local only — runs on your laptop, not polled by DevAtlas."
              : project.live_url || project.health_url
                ? `Polled every ${project.check_interval_minutes} minutes.`
                : "No live URL — not monitored."}
          </Row>
          <Row label="Added">
            {project.created_at
              ? new Date(project.created_at).toLocaleString()
              : "—"}
          </Row>
        </dl>
      </div>

      {/* Batch 5: the Activity placeholder becomes the real
          integrations surface — GitHub state + Render deploys. */}
      <div className="mt-8">
        <h2 className="mb-1 text-lg font-medium text-ink">Integrations</h2>
        <p className="mb-4 text-sm text-muted">
          Read-only views of this project's repo and deploys. Sync pulls
          fresh state; nothing here can change the project.
        </p>
        <IntegrationsPanel project={project} />
      </div>

      <button
        type="button"
        onClick={() => navigate("/")}
        className={`mt-6 ${buttonPrimary}`}
      >
        Back to overview
      </button>
    </motion.div>
  );
}
