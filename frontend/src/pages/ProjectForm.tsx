import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ApiError,
  projectsApi,
  type ProjectInput,
  type ProjectTier,
  type ProjectType,
} from "../lib/client.ts";
import { ErrorBox, Field, buttonPrimary, buttonSecondary, inputClass } from "../components/ui.tsx";

const TYPES: { value: ProjectType; label: string }[] = [
  { value: "website", label: "Website" },
  { value: "api", label: "API" },
  { value: "desktop", label: "Desktop app" },
  { value: "local", label: "Local service" },
  { value: "service", label: "Service" },
  { value: "automation", label: "Automation" },
  { value: "other", label: "Other" },
];

const TIERS: { value: ProjectTier; label: string }[] = [
  { value: "free", label: "Free" },
  { value: "paid", label: "Paid" },
  { value: "trial", label: "Trial" },
];

const EMPTY: ProjectInput = {
  name: "",
  description: "",
  type: "website",
  live_url: "",
  health_url: "",
  repo_url: "",
  host: "",
  check_interval_minutes: 5,
  tier: "free",
};

export default function ProjectForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = id !== undefined;
  const navigate = useNavigate();
  const [form, setForm] = useState<ProjectInput>(EMPTY);
  const [loading, setLoading] = useState(isEdit);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isEdit || !id) return;
    projectsApi
      .get(Number(id))
      .then((p) =>
        setForm({
          name: p.name,
          description: p.description,
          type: p.type,
          live_url: p.live_url ?? "",
          health_url: p.health_url ?? "",
          repo_url: p.repo_url ?? "",
          host: p.host ?? "",
          check_interval_minutes: p.check_interval_minutes,
          tier: p.tier,
        }),
      )
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Could not load project"),
      )
      .finally(() => setLoading(false));
  }, [id, isEdit]);

  const set = <K extends keyof ProjectInput>(key: K, value: ProjectInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    // Empty optional strings become null — the API treats "" as a URL
    // and would reject it.
    const payload: ProjectInput = {
      ...form,
      live_url: form.live_url?.trim() ? form.live_url.trim() : null,
      health_url: form.health_url?.trim() ? form.health_url.trim() : null,
      repo_url: form.repo_url?.trim() ? form.repo_url.trim() : null,
      host: form.host?.trim() ? form.host.trim() : null,
      description: form.description?.trim() ?? "",
    };
    try {
      const saved = isEdit
        ? await projectsApi.update(Number(id), payload)
        : await projectsApi.create(payload);
      navigate(`/projects/${saved.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save project");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <p className="text-sm text-muted">Loading…</p>;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="max-w-2xl"
    >
      <h1 className="mb-6 text-2xl font-semibold tracking-tight text-ink">
        {isEdit ? "Edit project" : "Add project"}
      </h1>
      <form
        onSubmit={submit}
        className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6"
      >
        <ErrorBox message={error} />
        <Field label="Name">
          <input
            className={inputClass}
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Rung"
            maxLength={100}
            required
          />
        </Field>
        <Field label="Description">
          <textarea
            className={inputClass}
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="What this project does, in one or two lines."
            rows={3}
            maxLength={2000}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select
              className={inputClass}
              value={form.type}
              onChange={(e) => set("type", e.target.value as ProjectType)}
            >
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tier">
            <select
              className={inputClass}
              value={form.tier}
              onChange={(e) => set("tier", e.target.value as ProjectTier)}
            >
              {TIERS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Live URL" hint="The public URL, e.g. https://rung-cp.vercel.app">
          <input
            className={inputClass}
            type="url"
            value={form.live_url ?? ""}
            onChange={(e) => set("live_url", e.target.value)}
            placeholder="https://…"
          />
        </Field>
        <Field
          label="Health URL"
          hint="Optional endpoint that returns the service status, e.g. https://…/api/v1/health"
        >
          <input
            className={inputClass}
            type="url"
            value={form.health_url ?? ""}
            onChange={(e) => set("health_url", e.target.value)}
            placeholder="https://…/health"
          />
        </Field>
        <Field label="Repository URL">
          <input
            className={inputClass}
            type="url"
            value={form.repo_url ?? ""}
            onChange={(e) => set("repo_url", e.target.value)}
            placeholder="https://github.com/…"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Host" hint="e.g. Vercel, Render, Laptop">
            <input
              className={inputClass}
              value={form.host ?? ""}
              onChange={(e) => set("host", e.target.value)}
              placeholder="Vercel"
              maxLength={200}
            />
          </Field>
          <Field label="Check every (minutes)" hint="1–60 minutes.">
            <input
              className={inputClass}
              type="number"
              min={1}
              max={60}
              value={form.check_interval_minutes}
              onChange={(e) =>
                set("check_interval_minutes", Number(e.target.value))
              }
            />
          </Field>
        </div>
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className={buttonPrimary}>
            {busy ? "Saving…" : isEdit ? "Save changes" : "Add project"}
          </button>
          <button
            type="button"
            className={buttonSecondary}
            onClick={() => navigate(-1)}
          >
            Cancel
          </button>
        </div>
      </form>
    </motion.div>
  );
}
