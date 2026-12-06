import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  agentsApi,
  projectsApi,
  type LocalAgentRow,
  type LocalServiceRow,
  type Project,
} from "../../lib/client.ts";
import { formatDuration, formatRelative } from "../../lib/status.ts";
import {
  ErrorBox,
  Field,
  NoteBox,
  buttonPrimary,
  buttonSecondary,
  inputClass,
} from "../ui.tsx";

/* Batch 7 — local agent management.
 *
 * The agent runs on the laptop (local-agent/devatlas_agent.py) and
 * reports localhost service health. This section is where the
 * owner creates agents (token shown exactly once), manages the
 * services each agent probes, and sees agent freshness + host
 * stats. A silent agent reads "Laptop off" — grey, never down.
 */

function AgentBadge({ agent }: { agent: LocalAgentRow }) {
  return agent.stale ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2 py-0.5 text-xs text-muted">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
      Laptop off · seen {formatRelative(agent.last_seen_at)}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-900 bg-emerald-950 px-2 py-0.5 text-xs text-emerald-300">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
      Reporting · seen {formatRelative(agent.last_seen_at)}
    </span>
  );
}

function HostStats({ agent }: { agent: LocalAgentRow }) {
  const h = agent.host;
  if (!h) return null;
  const bits: string[] = [];
  if (h.mem_used_pct != null) bits.push(`RAM ${Math.round(h.mem_used_pct)}%`);
  if (h.disk_free_gb != null) bits.push(`${h.disk_free_gb} GB free`);
  if (h.uptime_s != null) bits.push(`up ${formatDuration(h.uptime_s)}`);
  if (agent.hostname) bits.push(agent.hostname);
  if (bits.length === 0) return null;
  return <p className="mt-1 font-mono text-xs text-muted">{bits.join(" · ")}</p>;
}

function ServiceRow({
  agent,
  service,
  onChanged,
}: {
  agent: LocalAgentRow;
  service: LocalServiceRow;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setErr(null);
    try {
      await agentsApi.updateService(agent.id, service.id, {
        enabled: !service.enabled,
      });
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not update service");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setErr(null);
    try {
      await agentsApi.removeService(agent.id, service.id);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not delete service");
    } finally {
      setBusy(false);
    }
  };

  const target =
    service.kind === "http"
      ? `${service.host}:${service.port}${service.path}`
      : `${service.host}:${service.port}`;

  return (
    <li className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-navy px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">
          {service.name}{" "}
          <span className="font-mono text-xs text-muted">
            {service.slug}
          </span>
        </p>
        <p className="font-mono text-xs text-muted">
          {service.kind.toUpperCase()} {target}
          {service.expected_status
            ? ` · expects HTTP ${service.expected_status}`
            : ""}
          {service.enabled ? "" : " · paused"}
        </p>
        <ErrorBox message={err} />
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggle()}
        className={buttonSecondary}
      >
        {service.enabled ? "Pause" : "Resume"}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void remove()}
        className={buttonSecondary}
      >
        Delete
      </button>
    </li>
  );
}

function AddServiceForm({
  agent,
  localProjects,
  onChanged,
}: {
  agent: LocalAgentRow;
  localProjects: Project[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"http" | "tcp">("http");
  const [host, setHost] = useState("127.0.0.1");
  const [port, setPort] = useState("");
  const [path, setPath] = useState("/");
  const [projectId, setProjectId] = useState<string>("new");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const linkedIds = new Set(agent.services.map((s) => s.project_id));
  const linkable = localProjects.filter((p) => !linkedIds.has(p.id));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const portNum = Number(port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setErr("Port must be between 1 and 65535");
      return;
    }
    setBusy(true);
    try {
      await agentsApi.createService(agent.id, {
        name: name.trim(),
        kind,
        host: host.trim(),
        port: portNum,
        path: kind === "http" ? path.trim() || "/" : "/",
        slow_ms: 2000,
        ...(projectId !== "new" ? { project_id: Number(projectId) } : {}),
      });
      setName("");
      setPort("");
      setPath("/");
      setProjectId("new");
      setOpen(false);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not add service");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className={buttonSecondary}
        onClick={() => setOpen(true)}
      >
        Add service
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="mt-3 flex flex-col gap-3 rounded-md border border-line bg-navy p-3"
    >
      <ErrorBox message={err} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Service name">
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="n8n"
            required
          />
        </Field>
        <Field label="Probe kind">
          <select
            className={inputClass}
            value={kind}
            onChange={(e) => setKind(e.target.value as "http" | "tcp")}
          >
            <option value="http">HTTP</option>
            <option value="tcp">TCP connect</option>
          </select>
        </Field>
        <Field
          label="Host"
          hint="Use localhost for IPv6-bound services like Vite — 127.0.0.1 won't reach them"
        >
          <input
            className={inputClass}
            value={host}
            onChange={(e) => setHost(e.target.value)}
            required
          />
        </Field>
        <Field label="Port">
          <input
            className={inputClass}
            value={port}
            onChange={(e) => setPort(e.target.value)}
            inputMode="numeric"
            placeholder="5678"
            required
          />
        </Field>
        {kind === "http" ? (
          <Field label="Health path" hint="e.g. /healthz — any status under 500 counts as up">
            <input
              className={inputClass}
              value={path}
              onChange={(e) => setPath(e.target.value)}
            />
          </Field>
        ) : null}
        <Field label="Project">
          <select
            className={inputClass}
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="new">Create a new local project</option>
            {linkable.map((p) => (
              <option key={p.id} value={p.id}>
                Link: {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={buttonPrimary}>
          {busy ? "Adding…" : "Add service"}
        </button>
        <button
          type="button"
          className={buttonSecondary}
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function AgentCard({
  agent,
  localProjects,
  onChanged,
}: {
  agent: LocalAgentRow;
  localProjects: Project[];
  onChanged: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const remove = async () => {
    try {
      await agentsApi.remove(agent.id);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not delete agent");
    }
  };

  return (
    <div className="rounded-lg border border-line bg-navy p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">{agent.name}</h3>
        <AgentBadge agent={agent} />
        <span className="ml-auto font-mono text-xs text-muted">
          every ~{agent.report_interval_s}s
        </span>
      </div>
      <HostStats agent={agent} />
      <ErrorBox message={err} />
      {agent.services.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2">
          {agent.services.map((s) => (
            <ServiceRow
              key={s.id}
              agent={agent}
              service={s}
              onChanged={onChanged}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted">
          No services yet — add one, then mirror it in the agent's
          config file on the laptop.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <AddServiceForm
          agent={agent}
          localProjects={localProjects}
          onChanged={onChanged}
        />
        {confirmDelete ? (
          <span className="ml-auto flex items-center gap-2">
            <span className="text-xs text-muted">
              Delete agent + token?
            </span>
            <button
              type="button"
              className={buttonSecondary}
              onClick={() => void remove()}
            >
              Yes, delete
            </button>
            <button
              type="button"
              className={buttonSecondary}
              onClick={() => setConfirmDelete(false)}
            >
              Keep
            </button>
          </span>
        ) : (
          <button
            type="button"
            className={`ml-auto ${buttonSecondary}`}
            onClick={() => setConfirmDelete(true)}
          >
            Delete agent
          </button>
        )}
      </div>
    </div>
  );
}

export default function LocalAgentSection() {
  const [agents, setAgents] = useState<LocalAgentRow[] | null>(null);
  const [localProjects, setLocalProjects] = useState<Project[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [rows, projects] = await Promise.all([
        agentsApi.list(),
        projectsApi.list(),
      ]);
      setAgents(rows);
      setLocalProjects(projects.filter((p) => p.local_only));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not load agents");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const made = await agentsApi.create(name.trim());
      setNewToken(made.token);
      setName("");
      await load();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not create agent");
    } finally {
      setBusy(false);
    }
  };

  const copyToken = async () => {
    if (!newToken) return;
    try {
      await navigator.clipboard.writeText(newToken);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="mb-6 rounded-lg border border-line bg-raised p-6">
      <h2 className="mb-2 text-base font-medium text-ink">Local agent</h2>
      <p className="mb-4 text-sm text-muted">
        Services on your laptop (n8n, Canvix, wacrm…) can't be probed
        from outside — the laptop has no public address. The local
        agent runs on the laptop and reports their health here every
        minute. When the laptop is off, they read{" "}
        <span className="text-ink">Laptop off</span> — never down.
      </p>
      <ErrorBox message={err} />

      {newToken ? (
        <div className="mb-4 rounded-md border border-amber-900 bg-amber-950 p-4">
          <p className="text-sm font-medium text-amber-200">
            Agent token — shown once, save it now
          </p>
          <p className="mt-1 text-sm text-amber-100/80">
            Put it in{" "}
            <span className="font-mono">local-agent/devatlas-agent.json</span>{" "}
            on the laptop (see the example file), then run{" "}
            <span className="font-mono">start-local-agent.bat</span>. Only
            a hash is stored here — a lost token means deleting the
            agent and making a new one.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded border border-line bg-navy px-3 py-2 font-mono text-sm text-ink">
              {newToken}
            </code>
            <button
              type="button"
              className={buttonSecondary}
              onClick={() => void copyToken()}
            >
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              className={buttonSecondary}
              onClick={() => setNewToken(null)}
            >
              I saved it
            </button>
          </div>
        </div>
      ) : null}

      {agents === null ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : agents.length === 0 ? (
        <p className="mb-4 text-sm text-muted">
          No agents yet. Create one, add its services, and start the
          agent script on the laptop.
        </p>
      ) : (
        <div className="mb-4 flex flex-col gap-3">
          {agents.map((a) => (
            <AgentCard
              key={a.id}
              agent={a}
              localProjects={localProjects}
              onChanged={() => void load()}
            />
          ))}
        </div>
      )}

      <form onSubmit={create} className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field label="New agent name">
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Khalid laptop"
              required
            />
          </Field>
        </div>
        <button type="submit" disabled={busy} className={buttonPrimary}>
          {busy ? "Creating…" : "Create agent"}
        </button>
      </form>
      <NoteBox
        message={
          agents && agents.length > 0
            ? "Services added here must also exist in the agent's config file (same slug) — the agent only probes what its config lists."
            : null
        }
      />
    </section>
  );
}
