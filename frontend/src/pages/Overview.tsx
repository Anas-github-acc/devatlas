import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ApiError, projectsApi, type Project } from "../lib/client.ts";
import ProjectCard from "../components/ProjectCard.tsx";
import { ErrorBox, buttonPrimary } from "../components/ui.tsx";

/* Stagger container — cards enter one after another (FleetFlow
 * style). Only opacity + translate, so it stays GPU-cheap. The full
 * motion treatment (count-up stats, blur/scale modals, deeper 3D)
 * lands in Batch 3, on this foundation. */
const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
};

export default function Overview() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    projectsApi
      .list()
      .then(setProjects)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Could not load projects"),
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Projects
          </h1>
          <p className="text-sm text-muted">
            {loading
              ? "Loading…"
              : `${projects.length} project${projects.length === 1 ? "" : "s"} in your atlas`}
          </p>
        </div>
        <Link to="/projects/new" className={`ml-auto ${buttonPrimary}`}>
          Add project
        </Link>
      </div>

      <ErrorBox message={error} />

      {loading ? (
        <p className="text-sm text-muted">Loading projects…</p>
      ) : projects.length === 0 ? (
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
          initial="hidden"
          animate="show"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </motion.div>
      )}
    </div>
  );
}
