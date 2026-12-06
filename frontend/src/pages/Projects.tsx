/* Projects (redesign round 6) — the full projects list as a real
 * table, replacing the Batch 6 placeholder. The data is the overview
 * payload (status, latest check, 24h uptime — everything the table
 * needs), so no new endpoint was added. Sortable columns, a status
 * filter and a name search — the audit's "search, filter, sort" item,
 * delivered now for Projects. Rows open the project detail page.
 * Incidents still waits for Batch 4 (no incident data exists yet). */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ApiError,
  projectsApi,
  type OverviewData,
  type ProjectStatus,
} from "../lib/client.ts";
import {
  displayStatus,
  formatRelative,
  formatResponseMs,
  formatUptime,
  type DisplayStatusKey,
} from "../lib/status.ts";
import DataTable from "../components/DataTable.tsx";
import { ErrorBox, buttonPrimary, inputClass } from "../components/ui.tsx";

const STATUS_FILTERS: Array<{ key: DisplayStatusKey | "all"; label: string }> = [
  { key: "all", label: "All statuses" },
  { key: "live", label: "Live" },
  { key: "warning", label: "Slow" },
  { key: "down", label: "Down" },
  { key: "unverified", label: "Unverified" },
  { key: "no_live_url", label: "No live URL" },
  { key: "local_only", label: "Local only" },
  { key: "laptop_off", label: "Laptop off" },
];

function StatusCell({ status }: { status: ProjectStatus }) {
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

const columns: ColumnDef<ProjectStatus, unknown>[] = [
  {
    accessorKey: "project.name",
    header: "Project",
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">
          {row.original.project.name}
        </p>
        <p className="truncate text-xs text-muted">
          {row.original.project.type}
          {row.original.project.host ? ` · ${row.original.project.host}` : ""}
        </p>
      </div>
    ),
    sortingFn: (a, b) =>
      a.original.project.name.localeCompare(b.original.project.name),
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => <StatusCell status={row.original} />,
    sortingFn: (a, b) =>
      displayStatus(a.original).rank - displayStatus(b.original).rank,
  },
  {
    id: "response",
    header: "Response",
    cell: ({ row }) => (
      <span className="font-mono text-[13px] text-ink">
        {formatResponseMs(row.original.latest_check?.response_ms ?? null)}
      </span>
    ),
    sortingFn: (a, b) => {
      const av = a.original.latest_check?.response_ms;
      const bv = b.original.latest_check?.response_ms;
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return av - bv;
    },
  },
  {
    id: "uptime",
    header: "Uptime 24h",
    cell: ({ row }) => (
      <span className="font-mono text-[13px] text-ink">
        {formatUptime(row.original.uptime_24h.uptime_pct)}
      </span>
    ),
    sortingFn: (a, b) => {
      const av = a.original.uptime_24h.uptime_pct;
      const bv = b.original.uptime_24h.uptime_pct;
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return av - bv;
    },
  },
  {
    id: "checked",
    header: "Last checked",
    cell: ({ row }) => (
      <span className="font-mono text-[13px] text-ink">
        {formatRelative(row.original.latest_check?.checked_at ?? null)}
      </span>
    ),
    sortingFn: (a, b) =>
      (a.original.latest_check?.checked_at ?? "").localeCompare(
        b.original.latest_check?.checked_at ?? "",
      ),
  },
  {
    id: "failures",
    header: "Failed",
    cell: ({ row }) => (
      <span className="font-mono text-[13px] text-ink">
        {row.original.consecutive_failures > 0
          ? `${row.original.consecutive_failures} in a row`
          : "—"}
      </span>
    ),
    sortingFn: (a, b) =>
      a.original.consecutive_failures - b.original.consecutive_failures,
  },
];

export default function Projects() {
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<DisplayStatusKey | "all">("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    projectsApi
      .overview()
      .then(setData)
      .catch((err) =>
        setError(
          err instanceof ApiError ? err.message : "Could not load projects",
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.projects.filter((ps) => {
      if (statusFilter !== "all" && displayStatus(ps).key !== statusFilter) {
        return false;
      }
      if (q !== "" && !ps.project.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, statusFilter, search]);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
            Projects
          </h1>
          <p className="mt-1 text-sm text-body">
            {loading
              ? "Loading…"
              : data
                ? `${data.summary.total} project${data.summary.total === 1 ? "" : "s"} in your atlas`
                : "No projects yet"}
          </p>
        </div>
        <div className="ml-auto">
          <Link to="/projects/new" className={buttonPrimary}>
            Add project
          </Link>
        </div>
      </div>

      <ErrorBox message={error} />

      {loading && !data ? (
        <div aria-label="Loading projects" aria-busy="true">
          <div className="h-[320px] animate-pulse rounded-xl bg-surface" />
        </div>
      ) : !data || data.projects.length === 0 ? (
        <div className="glass rounded-xl p-8 text-center">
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
        <div className="glass rounded-xl p-5">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects…"
              aria-label="Search projects"
              className={`${inputClass} w-full sm:w-64`}
            />
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as DisplayStatusKey | "all")
              }
              aria-label="Filter by status"
              className={`${inputClass} w-auto`}
            >
              {STATUS_FILTERS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            <span className="ml-auto font-mono text-xs text-muted">
              {filtered.length} of {data.projects.length} shown
            </span>
          </div>
          <DataTable<ProjectStatus>
            columns={columns}
            data={filtered}
            emptyMessage={
              search.trim() !== "" || statusFilter !== "all"
                ? "No projects match this filter"
                : "No projects yet"
            }
            onRowClick={(row) => navigate(`/projects/${row.project.id}`)}
          />
        </div>
      )}
    </div>
  );
}
